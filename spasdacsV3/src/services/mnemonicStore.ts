/**
 * mnemonicStore — reactive singleton for Gateway mnemonic catalog.
 *
 * Endpoints used:
 *   GET <gatewayUrl>/telemetry/subsystems             → { subsystems: string[] }
 *   GET <gatewayUrl>/tm/mnemonics                     → { mnemonics: string[] } (Redis live key list)
 *   GET <gatewayUrl>/mnemonics/tm                     → MnemonicInfo[] (MongoDB with metadata)
 *   GET <gatewayUrl>/get/mnemonics/tm/{subsystem}     → string[]
 *   GET <gatewayUrl>/get/mnemonics/tm/{sub}/{mnem}/range → string[]
 *
 * Falls back to SIMULATED_TOPICS when the gateway is offline.
 */

import { ref } from 'vue'
import { SIMULATED_TOPICS, type MnemonicInfo } from '../types'

// ── Config ────────────────────────────────────────────────────────────────

/** Gateway base URL — reactive so it can be changed from the Inspector UI. */
export const gatewayUrl = ref<string>(
  (import.meta.env.VITE_GATEWAY_URL as string | undefined) ?? 'http://localhost:8090'
)

// ── Reactive state ────────────────────────────────────────────────────────

export const subsystems       = ref<string[]>([])
export const liveMnemonics    = ref<string[]>([])
export const mnemonicCatalog  = ref<MnemonicInfo[]>([])
export const gatewayAvailable = ref(false)
export const mnemonicsLoading = ref(false)

/** Human-readable reason for the last failed fetch, empty on success. */
export const lastError = ref<string>('')

// ── Load function ─────────────────────────────────────────────────────────

/**
 * Fetch mnemonic data from the Gateway.
 * Skips re-fetch unless `force = true`.
 * Updates `gatewayUrl` if a new `url` argument is supplied.
 */
export async function loadMnemonics(force = false, url?: string): Promise<void> {
  if (url) gatewayUrl.value = url.replace(/\/$/, '')
  if (!force && gatewayAvailable.value) return
  if (mnemonicsLoading.value) return

  mnemonicsLoading.value = true
  lastError.value = ''

  const base = gatewayUrl.value

  try {
    const [subsysRes, liveRes, catalogRes] = await Promise.allSettled([
      fetch(`${base}/telemetry/subsystems`),
      fetch(`${base}/tm/mnemonics`),
      fetch(`${base}/mnemonics/tm`),
    ])

    // ── Subsystem list (/telemetry/subsystems) ────────────────────────────
    if (subsysRes.status === 'fulfilled' && subsysRes.value.ok) {
      const data = (await subsysRes.value.json()) as { subsystems?: string[] }
      subsystems.value = data.subsystems ?? []
    }

    // ── Live key list (/tm/mnemonics) ─────────────────────────────────────
    if (liveRes.status === 'rejected') {
      lastError.value = `Network error: ${(liveRes.reason as Error)?.message ?? liveRes.reason}`
    } else if (!liveRes.value.ok) {
      lastError.value = `HTTP ${liveRes.value.status} from ${base}/tm/mnemonics`
    } else {
      const data = (await liveRes.value.json()) as { mnemonics?: string[] }
      liveMnemonics.value = data.mnemonics ?? []
      gatewayAvailable.value = true
    }

    // ── Rich catalog (/mnemonics/tm) ──────────────────────────────────────
    if (catalogRes.status === 'fulfilled' && catalogRes.value.ok) {
      const data = (await catalogRes.value.json()) as Array<{
        cdbMnemonic?: string
        subsystem?: string
        type?: string
        unit?: string
      }>
      mnemonicCatalog.value = data
        .filter((d) => d.cdbMnemonic)
        .map((d) => ({
          mnemonic:  d.cdbMnemonic!,
          subsystem: d.subsystem,
          type:      d.type,
          unit:      d.unit,
        }))
    }

    if (!gatewayAvailable.value && !lastError.value) {
      lastError.value = 'No mnemonics returned.'
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e)
    lastError.value = msg
    console.warn('[mnemonicStore] Gateway fetch failed:', msg)
  } finally {
    mnemonicsLoading.value = false
  }
}

// ── Per-subsystem helpers ─────────────────────────────────────────────────

/**
 * Fetch the list of mnemonic names belonging to a subsystem.
 * Returns empty array on network failure (offline-safe).
 */
export async function loadMnemonicsForSubsystem(subsystem: string): Promise<string[]> {
  const base = gatewayUrl.value
  try {
    const res = await fetch(`${base}/get/mnemonics/tm/${subsystem}`)
    if (!res.ok) return []
    const data = await res.json()
    return Array.isArray(data) ? (data as string[]) : []
  } catch {
    return []
  }
}

/**
 * Fetch the discrete possible states (range) for a mnemonic.
 * Returns empty array when the mnemonic is continuous or on error.
 */
export async function loadMnemonicRange(subsystem: string, mnemonic: string): Promise<string[]> {
  const base = gatewayUrl.value
  try {
    const res = await fetch(`${base}/get/mnemonics/tm/${subsystem}/${mnemonic}/range`)
    if (!res.ok) return []
    const data = await res.json()
    return Array.isArray(data) ? (data as string[]) : []
  } catch {
    return []
  }
}

// ── Suggestions helper ────────────────────────────────────────────────────

/** Build a flat suggestion list: catalog → liveMnemonics → SIMULATED_TOPICS fallback */
export function buildSuggestions(): { value: string; label: string }[] {
  if (mnemonicCatalog.value.length > 0) {
    return mnemonicCatalog.value.map((m) => ({
      value: m.mnemonic,
      label: [m.mnemonic, m.subsystem, m.unit].filter(Boolean).join(' · '),
    }))
  }
  if (liveMnemonics.value.length > 0) {
    return liveMnemonics.value.map((v) => ({ value: v, label: v }))
  }
  return [...SIMULATED_TOPICS].map((t) => ({ value: t, label: t }))
}
