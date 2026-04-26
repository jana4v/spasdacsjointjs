/**
 * TelemetryEngine — JointJS+ port of V2's MqttTelemetry.
 *
 * Connects to an MQTT broker (WebSocket) and applies live telemetry values
 * to the JointJS+ graph model by setting cell properties via `cell.prop()`.
 *
 * Topic contract:
 *   <prefix>/tm_map       — delta updates, JSON array of single-key objects
 *   <prefix>/tm_map/full  — full snapshot,  JSON array of single-key objects
 *   <prefix>/heartbeat    — "OK" | "NO_DATA"
 *
 * Payload example:  [{"TEMP":"47.3"},{"PRESS":"1013"},{"STATUS":"OK"}]
 *
 * In TelemetryBinding, `binding.topic` is treated as the mnemonic name
 * (e.g. "TEMP"), not an MQTT topic path.
 *
 * targetProp convention:
 *   - Paths with '/' → cell.prop(targetProp, value)
 *     e.g. "attrs/body/fill", "attrs/label/text"
 *   - Plain names    → cell.prop(targetProp, value)
 *     e.g. "opacity", "isInvalid"
 *   Both use the same cell.prop() call — JointJS+ handles path notation natively.
 */

import mqtt, { type MqttClient } from 'mqtt'
import type { dia } from '@joint/plus'
import type { TelemetryBinding, MqttConfig } from '../types'
import {
  setTelemetryValue,
  clearTelemetryStore,
  getAllValues,
} from './telemetryStore'
import { mnemonicCatalog } from '../services/mnemonicStore'

// ── TM accessor (supports TM["MNEM"] and TM.SUBSYSTEM.MNEM) ─────────────────

function buildTMAccessor(values: Record<string, unknown>): Record<string, unknown> {
  const bySubsystem: Record<string, Record<string, unknown>> = {}
  for (const info of mnemonicCatalog.value) {
    if (!info.subsystem || !(info.mnemonic in values)) continue
    ;(bySubsystem[info.subsystem] ??= {})[info.mnemonic] = values[info.mnemonic]
  }

  return new Proxy(values as Record<string | symbol, unknown>, {
    get(target, prop) {
      if (typeof prop !== 'string') return undefined
      if (prop in target) return target[prop]        // TM["MNEMONIC"]
      if (prop in bySubsystem) return bySubsystem[prop] // TM.SUBSYSTEM
      return undefined
    },
  }) as unknown as Record<string, unknown>
}

// ── CSS colour guard ─────────────────────────────────────────────────────────

/** Properties that expect a CSS colour string */
const COLOR_PROP_KEYWORDS = ['fill', 'stroke', 'color', 'background', 'statusColor']

function isColorProp(targetProp: string): boolean {
  const lc = targetProp.toLowerCase()
  return COLOR_PROP_KEYWORDS.some(k => lc.endsWith(k))
}

function isValidCssColor(val: unknown): boolean {
  if (typeof val !== 'string') return false
  const s = new Option().style
  s.color = val
  return s.color !== ''
}

// ── Animation interval ───────────────────────────────────────────────────────

const ANIM_INTERVAL_MS = 80

// ── TelemetryEngine ──────────────────────────────────────────────────────────

export class TelemetryEngine {
  private graph: dia.Graph
  private client: MqttClient | null = null
  private config: MqttConfig | null = null
  private animIntervalId: ReturnType<typeof setInterval> | null = null

  /** Called whenever the broker connection state changes. */
  onConnectionChange?: (connected: boolean) => void
  /** Called when a heartbeat message is received. */
  onHeartbeat?: (status: string) => void

  constructor(graph: dia.Graph) {
    this.graph = graph
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  connect(config: MqttConfig): void {
    if (this.client) return
    this.config = config

    this.client = mqtt.connect(config.brokerUrl, {
      username:      config.username  || undefined,
      password:      config.password  || undefined,
      clean:         true,
      reconnectPeriod: 3000,
    })

    this.client.on('connect', () => {
      console.log('[TelemetryEngine] Connected to', config.brokerUrl)
      this.onConnectionChange?.(true)
      const { prefix } = config
      this.client!.subscribe(`${prefix}/tm_map/full`, { qos: 1 })
      this.client!.subscribe(`${prefix}/tm_map`,      { qos: 0 })
      this.client!.subscribe(`${prefix}/heartbeat`,   { qos: 0 })
    })

    this.client.on('error', (err) => {
      console.error('[TelemetryEngine] Error:', err.message)
      this.onConnectionChange?.(false)
    })

    this.client.on('close', () => {
      console.log('[TelemetryEngine] Disconnected')
      this.onConnectionChange?.(false)
    })

    this.client.on('message', (topic, payload) => {
      this.handleMessage(topic, payload.toString())
    })

    // Animation loop for future switch/wheel animations
    this.animIntervalId = setInterval(() => this.animateElements(), ANIM_INTERVAL_MS)
  }

  disconnect(): void {
    if (this.animIntervalId !== null) {
      clearInterval(this.animIntervalId)
      this.animIntervalId = null
    }
    if (this.client) {
      this.client.end()
      this.client = null
    }
    clearTelemetryStore()
    this.onConnectionChange?.(false)
  }

  // ── Message handling ───────────────────────────────────────────────────────

  private handleMessage(topic: string, payload: string): void {
    if (!this.config) return
    const { prefix } = this.config

    if (topic === `${prefix}/heartbeat`) {
      this.onHeartbeat?.(payload)
      return
    }

    if (
      topic === `${prefix}/tm_map` ||
      topic === `${prefix}/tm_map/full`
    ) {
      this.parseTmMap(payload)
    }
  }

  /**
   * Parse a JSON array of single-key objects into a mnemonic→value map,
   * write every value to the shared store, then apply to JointJS+ graph.
   */
  private parseTmMap(raw: string): void {
    let items: Record<string, unknown>[]
    try {
      items = JSON.parse(raw)
      if (!Array.isArray(items)) return
    } catch {
      console.warn('[TelemetryEngine] Failed to parse tm_map payload:', raw.slice(0, 120))
      return
    }

    const values: Record<string, unknown> = {}
    for (const item of items) {
      const keys = Object.keys(item)
      if (keys.length === 1) {
        values[keys[0]] = item[keys[0]]
      }
    }

    for (const [key, val] of Object.entries(values)) {
      setTelemetryValue(key, val)
    }

    this.applyValues(values)
  }

  // ── Binding application ────────────────────────────────────────────────────

  /** Walk all element/link telemetry bindings and apply matching values. */
  private applyValues(values: Record<string, unknown>): void {
    const allCells: (dia.Element | dia.Link)[] = [
      ...this.graph.getElements(),
      ...this.graph.getLinks(),
    ]

    for (const cell of allCells) {
      const bindings: TelemetryBinding[] = (cell.prop('telemetryBindings') as TelemetryBinding[] | undefined) ?? []
      if (!bindings.length) continue

      for (const binding of bindings) {
        if (binding.script) {
          // Script bindings use the full TM context
          this.applyBinding(cell, binding, undefined)
          continue
        }
        if (!(binding.topic in values)) continue
        this.applyBinding(cell, binding, values[binding.topic])
      }
    }
  }

  /**
   * Apply one binding to a cell.
   * Handles script (multi-property, full TM context), rules, and transform.
   */
  private applyBinding(
    cell: dia.Element | dia.Link,
    binding: TelemetryBinding,
    rawValue: unknown
  ): void {
    if (binding.script) {
      try {
        // eslint-disable-next-line no-new-func
        const result = new Function('TM', `"use strict"; ${binding.script}`)(
          buildTMAccessor(getAllValues())
        )
        if (result !== null && typeof result === 'object' && !Array.isArray(result)) {
          for (const [key, val] of Object.entries(result as Record<string, unknown>)) {
            cell.prop(key, val)
          }
        } else if (result !== undefined) {
          cell.prop(binding.targetProp, result)
        }
      } catch {
        /* silent — script errors don't break the diagram */
      }
      return
    }

    const tm = buildTMAccessor(getAllValues())
    const resolved = this.evaluate(binding, rawValue, tm)
    if (resolved === undefined) return

    // Guard: reject non-colour strings for colour properties
    if (isColorProp(binding.targetProp) && !isValidCssColor(resolved)) {
      console.warn(
        `[TelemetryEngine] "${resolved}" is not a valid CSS color for "${binding.targetProp}" — ` +
        `add a transform/rules to convert the raw value to a color string`
      )
      return
    }

    // Apply via JointJS+ cell.prop() — handles both "attrs/body/fill" paths and
    // plain model props like "opacity" or "isInvalid"
    cell.prop(binding.targetProp, resolved)
  }

  // ── Binding evaluation ─────────────────────────────────────────────────────
  // Pipeline: transform (or transformScript) first, then rules on the transformed value.

  private evaluate(
    binding: TelemetryBinding,
    value: unknown,
    tm: Record<string, unknown>
  ): unknown {
    let v = value

    if (binding.transformScript) {
      try {
        // eslint-disable-next-line no-new-func
        v = new Function('value', 'TM', `"use strict"; ${binding.transformScript}`)(value, tm)
      } catch {
        v = String(value)
      }
    } else if (binding.transform) {
      try {
        // eslint-disable-next-line no-new-func
        v = new Function('value', `"use strict"; return (${binding.transform})`)(value)
      } catch {
        v = String(value)
      }
    }

    if (binding.rules?.length) {
      for (const rule of binding.rules) {
        try {
          // eslint-disable-next-line no-new-func
          const match = new Function('value', `"use strict"; return !!(${rule.condition})`)(v)
          if (match) return rule.value
        } catch {
          // skip malformed condition
        }
      }
    }

    return v
  }

  // ── Animation loop ─────────────────────────────────────────────────────────
  // Placeholder for future SCADA shape animations (flow lines, wheels, etc.)

  private animateElements(): void {
    const links = this.graph.getLinks()
    const DASH_PERIOD = 13

    for (const link of links) {
      if (!link.prop('flowActive')) continue
      const dir     = ((link.prop('flowDirection') as number) ?? 1) >= 0 ? 1 : -1
      const current = (link.prop('dashOffset') as number) ?? 0
      const next    = ((current + dir) % DASH_PERIOD + DASH_PERIOD) % DASH_PERIOD
      link.prop('dashOffset', next)
    }
  }
}
