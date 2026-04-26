/**
 * Diagram storage service — REST API client.
 * Backend is the Go gateway (default port 8090).
 * Falls back to localStorage when backend is unreachable.
 */

const LOCAL_STORAGE_KEY = 'spasdacsV3_diagrams'

// ── Types ─────────────────────────────────────────────────────────────────────

export interface DiagramMeta {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}

export interface DiagramPayload {
  name: string
  graphJson?: object
  canvasBackground?: string
}

export interface DiagramData extends DiagramMeta {
  graphJson?: object
  canvasBackground?: string
}

// ── Base URL ──────────────────────────────────────────────────────────────────

function getBaseUrl(): string {
  const raw = (
    (import.meta.env.VITE_DIAGRAM_API_URL as string | undefined) ??
    (import.meta.env.VITE_GATEWAY_URL as string | undefined) ??
    'http://localhost:8090'
  ).trim().replace(/\/+$/, '')
  // strip trailing /api if already included
  const base = raw.endsWith('/api') ? raw.slice(0, -4) : raw
  return `${base}/api`
}

async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${getBaseUrl()}${path}`, init)
}

// ── LocalStorage fallback ─────────────────────────────────────────────────────

function getLocalMap(): Record<string, DiagramData> {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as Record<string, DiagramData>
  } catch { return {} }
}

function setLocal(d: DiagramData) {
  const map = getLocalMap()
  map[d.id] = d
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(map))
}

function removeLocal(id: string) {
  const map = getLocalMap()
  delete map[id]
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(map))
}

function newId(): string {
  return `diag_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function listDiagrams(): Promise<DiagramMeta[]> {
  try {
    const res = await apiFetch('/diagrams')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const remote = (await res.json()) as DiagramMeta[]
    const localMap = getLocalMap()
    const remoteIds = new Set(remote.map(d => d.id))
    const localOnly = Object.values(localMap).filter(d => !remoteIds.has(d.id))
    return [...remote, ...localOnly]
  } catch {
    return Object.values(getLocalMap())
  }
}

export async function loadDiagram(id: string): Promise<DiagramData> {
  try {
    const res = await apiFetch(`/diagrams/${id}`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as DiagramData
  } catch {
    const local = getLocalMap()[id]
    if (local) return local
    throw new Error(`Diagram not found: ${id}`)
  }
}

export async function createDiagram(payload: DiagramPayload): Promise<DiagramData> {
  const now = new Date().toISOString()
  const doc: DiagramData = { id: newId(), ...payload, createdAt: now, updatedAt: now }
  try {
    const res = await apiFetch('/diagrams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(doc),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as DiagramData
  } catch {
    setLocal(doc)
    return doc
  }
}

export async function saveDiagram(id: string, payload: DiagramPayload): Promise<DiagramData> {
  const now = new Date().toISOString()
  const existing = getLocalMap()[id]
  const doc: DiagramData = { ...(existing ?? { id, createdAt: now }), ...payload, id, updatedAt: now }
  try {
    // Try PUT first, fall back to POST if not found
    let res = await apiFetch(`/diagrams/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(doc),
    })
    if (res.status === 404 || res.status === 405) {
      res = await apiFetch('/diagrams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(doc),
      })
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as DiagramData
  } catch {
    setLocal(doc)
    return doc
  }
}

export async function deleteDiagram(id: string): Promise<void> {
  try { await apiFetch(`/diagrams/${id}`, { method: 'DELETE' }) } finally { removeLocal(id) }
}
