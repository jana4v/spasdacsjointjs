/**
 * MqttTelemetry — connects to a real MQTT broker (via WebSocket) and
 * applies live telemetry to the GoJS diagram model.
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
 */

import mqtt, { type MqttClient } from "mqtt";
import * as go from "gojs";
import type { ScadaNodeData, ScadaLinkData, TelemetryBinding } from "../types";
import { setTelemetryValue, clearTelemetryStore, getAllValues } from "./telemetryStore";
import { mnemonicCatalog } from "../services/mnemonicStore";

/**
 * Build a TM accessor that supports both flat bracket notation (TM["MNEM"])
 * and dot notation (TM.SUBSYSTEM.MNEM) used in advanced binding scripts.
 *
 * The underlying store is always flat (mnemonic → value), so we build a
 * Proxy that intercepts subsystem-name accesses and returns a sub-object
 * containing all mnemonics belonging to that subsystem.
 */
function buildTMAccessor(values: Record<string, unknown>): Record<string, unknown> {
  // Build subsystem → { mnemonic → value } from the catalog
  const bySubsystem: Record<string, Record<string, unknown>> = {};
  for (const info of mnemonicCatalog.value) {
    if (!info.subsystem || !(info.mnemonic in values)) continue;
    (bySubsystem[info.subsystem] ??= {})[info.mnemonic] = values[info.mnemonic];
  }

  return new Proxy(values as Record<string | symbol, unknown>, {
    get(target, prop) {
      if (typeof prop !== "string") return undefined;
      if (prop in target) return target[prop];          // TM["MNEMONIC"]
      if (prop in bySubsystem) return bySubsystem[prop]; // TM.SUBSYSTEM
      return undefined;
    },
  }) as unknown as Record<string, unknown>;
}

/** Properties whose GoJS bound target expects a CSS color string */
const COLOR_PROPS = new Set(["statusColor", "stroke", "fill", "background"]);

/** Browser CSS colour validation — rejects "ON", "OFF", etc. */
function isValidCssColor(val: unknown): boolean {
  if (typeof val !== "string") return false;
  const s = new Option().style;
  s.color = val;
  return s.color !== "";
}

/** How often (ms) the flow/wheel animation runs (~12 fps) */
const ANIM_INTERVAL_MS = 80;

/** Dash period for marching-ants (strokeDashArray sum = 8 + 5) */
const DASH_PERIOD = 13;

export interface MqttConfig {
  /** WebSocket broker URL, e.g. "ws://localhost:9001" or "wss://broker.example.com:8884" */
  brokerUrl: string;
  /** MQTT topic prefix, e.g. "spacecraft/1" */
  prefix: string;
  username?: string;
  password?: string;
}

export class MqttTelemetry {
  private diagram: go.Diagram;
  private config: MqttConfig;
  private client: MqttClient | null = null;
  private animIntervalId: ReturnType<typeof setInterval> | null = null;

  /** Called whenever the broker connection state changes. */
  onConnectionChange?: (connected: boolean) => void;
  /** Called when a heartbeat message is received. */
  onHeartbeat?: (status: string) => void;

  constructor(diagram: go.Diagram, config: MqttConfig) {
    this.diagram = diagram;
    this.config = config;
  }

  start(): void {
    if (this.client) return;

    this.client = mqtt.connect(this.config.brokerUrl, {
      username:  this.config.username  || undefined,
      password:  this.config.password  || undefined,
      clean: true,
      reconnectPeriod: 3000,
    });

    this.client.on("connect", () => {
      console.log("[MqttTelemetry] Connected to", this.config.brokerUrl);
      this.onConnectionChange?.(true);
      const { prefix } = this.config;
      // Full snapshot first (retained), then ongoing deltas
      this.client!.subscribe(`${prefix}/tm_map/full`, { qos: 1 });
      this.client!.subscribe(`${prefix}/tm_map`,      { qos: 0 });
      this.client!.subscribe(`${prefix}/heartbeat`,   { qos: 0 });
    });

    this.client.on("error", (err) => {
      console.error("[MqttTelemetry] Error:", err.message);
      this.onConnectionChange?.(false);
    });

    this.client.on("close", () => {
      console.log("[MqttTelemetry] Disconnected");
      this.onConnectionChange?.(false);
    });

    this.client.on("message", (topic, payload) => {
      this.handleMessage(topic, payload.toString());
    });

    // Animation loop (Switch4P + MomentumWheel + link flow)
    this.animIntervalId = setInterval(() => this.animateSwitches(), ANIM_INTERVAL_MS);
  }

  stop(): void {
    if (this.animIntervalId !== null) {
      clearInterval(this.animIntervalId);
      this.animIntervalId = null;
    }
    if (this.client) {
      this.client.end();
      this.client = null;
    }
    clearTelemetryStore();
    this.onConnectionChange?.(false);
  }

  // ── Message handling ─────────────────────────────────────────────────────

  private handleMessage(topic: string, payload: string): void {
    const { prefix } = this.config;

    if (topic === `${prefix}/heartbeat`) {
      this.onHeartbeat?.(payload);
      return;
    }

    if (topic === `${prefix}/tm_map` || topic === `${prefix}/tm_map/full`) {
      this.parseTmMap(payload);
    }
  }

  /**
   * Parse a JSON array of single-key objects into a mnemonic→value map,
   * write every value to the shared store, then apply to GoJS model.
   */
  private parseTmMap(raw: string): void {
    let items: Record<string, unknown>[];
    try {
      items = JSON.parse(raw);
      if (!Array.isArray(items)) return;
    } catch {
      console.warn("[MqttTelemetry] Failed to parse tm_map payload:", raw.slice(0, 120));
      return;
    }

    // Build mnemonic→value map (each item has exactly one key)
    const values: Record<string, unknown> = {};
    for (const item of items) {
      const keys = Object.keys(item);
      if (keys.length === 1) {
        values[keys[0]] = item[keys[0]];
      }
    }

    // Write to shared store
    for (const [key, val] of Object.entries(values)) {
      setTelemetryValue(key, val);
    }

    // Apply to diagram model bindings
    this.applyValues(values);
  }

  /** Walk all node/link telemetry bindings and apply matching values. */
  private applyValues(values: Record<string, unknown>): void {
    this.diagram.model.commit((m) => {
      // Nodes
      (m.nodeDataArray as ScadaNodeData[]).forEach((nodeData) => {
        if (!nodeData.telemetryBindings?.length) return;
        nodeData.telemetryBindings.forEach((binding) => {
          if (binding.script) {
            // Script bindings pull from getAllValues() internally —
            // run them on every update regardless of topic
            this.applyBinding(m, nodeData, binding, undefined);
            return;
          }
          if (!(binding.topic in values)) return;
          this.applyBinding(m, nodeData, binding, values[binding.topic]);
        });
      });

      // Links
      (m as go.GraphLinksModel).linkDataArray.forEach((linkData) => {
        const ld = linkData as ScadaLinkData;
        if (!ld.telemetryBindings?.length) return;
        ld.telemetryBindings.forEach((binding) => {
          if (binding.script) {
            this.applyBinding(m, ld, binding, undefined);
            return;
          }
          if (!(binding.topic in values)) return;
          this.applyBinding(m, ld, binding, values[binding.topic]);
        });
      });
    }, "mqtt-telemetry");
  }

  /**
   * Apply one binding to a node/link data object.
   * Handles script (multi-property, full TM context), rules, and transform.
   */
  private applyBinding(
    m: go.Model,
    data: ScadaNodeData | ScadaLinkData,
    binding: TelemetryBinding,
    rawValue: unknown
  ): void {
    if (binding.script) {
      try {
        // eslint-disable-next-line no-new-func
        // Only 'TM' is injected — scripts declare their own 'value' via
        //   let value = TM["MNEMONIC"];
        // This avoids a SyntaxError when the script redeclares 'value'.
        const result = new Function("TM", `"use strict"; ${binding.script}`)(
          buildTMAccessor(getAllValues())
        );
        if (result !== null && typeof result === "object" && !Array.isArray(result)) {
          for (const [key, val] of Object.entries(result as Record<string, unknown>)) {
            m.setDataProperty(data, key, val);
          }
        } else if (result !== undefined) {
          m.setDataProperty(data, binding.targetProp, result);
        }
      } catch { /* silent — script errors don't break the diagram */ }
      return;
    }

    const tm = buildTMAccessor(getAllValues());
    const resolved = this.evaluate(binding, rawValue, tm);
    if (resolved === undefined) return;
    if (COLOR_PROPS.has(binding.targetProp) && !isValidCssColor(resolved)) {
      console.warn(`[MqttTelemetry] "${resolved}" is not a valid color for "${binding.targetProp}" — add rules to convert this value to a color`);
      return;
    }
    m.setDataProperty(data, binding.targetProp, resolved);
  }

  // ── Binding evaluation ───────────────────────────────────────────────────
  // Transform (script or inline) is applied first; rules run on the transformed value.

  private evaluate(
    binding: TelemetryBinding,
    value: unknown,
    tm: Record<string, unknown>
  ): unknown {
    let v = value;
    if (binding.transformScript) {
      try {
        // eslint-disable-next-line no-new-func
        v = new Function("value", "TM", `"use strict"; ${binding.transformScript}`)(value, tm);
      } catch {
        v = String(value);
      }
    } else if (binding.transform) {
      try {
        // eslint-disable-next-line no-new-func
        v = new Function("value", `"use strict"; return (${binding.transform})`)(value);
      } catch {
        v = String(value);
      }
    }
    if (binding.rules?.length) {
      for (const rule of binding.rules) {
        try {
          // eslint-disable-next-line no-new-func
          const match = new Function("value", `"use strict"; return !!(${rule.condition})`)(v);
          if (match) return rule.value;
        } catch {
          // skip malformed condition
        }
      }
    }
    return v;
  }

  // ── Animation loop ───────────────────────────────────────────────────────

  private animateSwitches(): void {
    const model = this.diagram.model as go.GraphLinksModel;
    const prevSkip = model.skipsUndoManager;
    model.skipsUndoManager = true;
    model.commit((m) => {
      // Switch3P routing animation — move sw3pAnim toward position (or level) at 0.15/frame (~600 ms/step)
      // Reads `position` first (new bindings), falls back to `level` for backwards-compat.
      (m.nodeDataArray as ScadaNodeData[]).forEach((nodeData) => {
        if (nodeData.category !== "Switch3P") return;
        const nd      = nodeData as any;
        const raw     = nd.position !== undefined ? Number(nd.position) : (typeof nd.level === "number" ? nd.level : 0);
        const target  = Math.max(0, Math.min(2, isNaN(raw) ? 0 : raw));
        const current = typeof nd.sw3pAnim === "number" ? nd.sw3pAnim : target;
        const delta   = target - current;
        if (Math.abs(delta) > 0.005) {
          const next = current + Math.sign(delta) * Math.min(0.15, Math.abs(delta));
          m.setDataProperty(nodeData, "sw3pAnim", next);
        }
      });
      // SP2T / SP2TNoBackGround — move sp2tAnim toward position (or level) at 0.15/frame
      (m.nodeDataArray as ScadaNodeData[]).forEach((nodeData) => {
        if (nodeData.category !== "SP2T" && nodeData.category !== "SP2TNoBackGround") return;
        const nd      = nodeData as any;
        const raw     = nd.position !== undefined ? Number(nd.position) : (typeof nd.level === "number" ? nd.level : 0);
        const target  = Math.max(0, Math.min(1, isNaN(raw) ? 0 : raw));
        const current = typeof nd.sp2tAnim === "number" ? nd.sp2tAnim : target;
        const delta   = target - current;
        if (Math.abs(delta) > 0.005) {
          const next = current + Math.sign(delta) * Math.min(0.15, Math.abs(delta));
          m.setDataProperty(nodeData, "sp2tAnim", next);
        }
      });
      // DP3T routing animation — move dp3tAnim toward position (or level) at 0.15/frame
      (m.nodeDataArray as ScadaNodeData[]).forEach((nodeData) => {
        if (nodeData.category !== "DP3T") return;
        const nd      = nodeData as any;
        const raw     = nd.position !== undefined ? Number(nd.position) : (typeof nd.level === "number" ? nd.level : 0);
        const target  = Math.max(0, Math.min(2, isNaN(raw) ? 0 : raw));
        const current = typeof nd.dp3tAnim === "number" ? nd.dp3tAnim : target;
        const delta   = target - current;
        if (Math.abs(delta) > 0.005) {
          const next = current + Math.sign(delta) * Math.min(0.15, Math.abs(delta));
          m.setDataProperty(nodeData, "dp3tAnim", next);
        }
      });
      // Switch4P routing animation — move sw4pAnim toward position (or level) at 0.15/frame
      (m.nodeDataArray as ScadaNodeData[]).forEach((nodeData) => {
        if (nodeData.category !== "Switch4P") return;
        const nd      = nodeData as any;
        const raw     = nd.position !== undefined ? Number(nd.position) : (typeof nd.level === "number" ? nd.level : 0);
        const target  = Math.max(0, Math.min(3, isNaN(raw) ? 0 : raw));
        const current = typeof nd.sw4pAnim === "number" ? nd.sw4pAnim : target;
        const delta   = target - current;
        if (Math.abs(delta) > 0.005) {
          const next = current + Math.sign(delta) * Math.min(0.15, Math.abs(delta));
          m.setDataProperty(nodeData, "sw4pAnim", next);
        }
      });
      // TransferSwitch routing animation — move xfrAnim toward position at 0.15/frame (STRAIGHT=0, CROSS=1)
      (m.nodeDataArray as ScadaNodeData[]).forEach((nodeData) => {
        if (nodeData.category !== "TransferSwitch") return;
        const nd = nodeData as any;
        // Coerce position to number so telemetry rules returning "0"/"1" work
        const posNum = Number(nd.position);
        const target   = Number.isNaN(posNum) ? 0 : Math.max(0, Math.min(1, posNum));
        const current  = typeof nd.xfrAnim === "number" ? nd.xfrAnim : target;
        const delta   = target - current;
        if (Math.abs(delta) > 0.005) {
          const next = current + Math.sign(delta) * Math.min(0.15, Math.abs(delta));
          m.setDataProperty(nodeData, "xfrAnim", next);
        }
      });
      // MomentumWheel rotation
      (m.nodeDataArray as ScadaNodeData[]).forEach((nodeData) => {
        if (nodeData.category !== "MomentumWheel") return;
        const nd = nodeData as any;
        const speed = typeof nd.wheelSpeed     === "number" ? nd.wheelSpeed     : 0;
        const dir   = typeof nd.wheelDirection === "number" ? nd.wheelDirection : 1;
        const step  = (speed / 6000) * 20 * (dir < 0 ? -1 : 1);
        const next  = ((nd.wheelAngle ?? 0) + step + 360) % 360;
        m.setDataProperty(nodeData, "wheelAngle", next);
      });
      // Per-link flow animation
      (m as go.GraphLinksModel).linkDataArray.forEach((linkData) => {
        const ld = linkData as ScadaLinkData;
        if (!ld.flowActive) return;
        const dir     = (ld.flowDirection ?? 1) >= 0 ? 1 : -1;
        const current = ld.dashOffset ?? 0;
        const next    = ((current + dir) % DASH_PERIOD + DASH_PERIOD) % DASH_PERIOD;
        m.setDataProperty(linkData, "dashOffset", next);
      });
    }, "anim");
    model.skipsUndoManager = prevSkip;
  }
}
