import { create } from 'zustand'
import { listNsoSources, testNsoSource, type NsoSource, type TestNsoResponse } from '../api/nso'
import { getErrorMessage } from '../api/errors'

export interface NsoServerStatus {
  status: 'ok' | 'failed' | 'unknown'
  version: string | null
  message: string | null
  checkedAt: number | null
  deviceCount: number | null
}

interface NsoStatusState {
  sources: NsoSource[]
  servers: Record<string, NsoServerStatus>
  setResult: (id: string, r: TestNsoResponse) => void
  setDeviceCount: (id: string, n: number) => void
  /** Re-read the server list and drop status for servers that are gone. */
  loadSources: () => Promise<NsoSource[]>
  /** Test one server now. */
  check: (id: string) => Promise<void>
  /** Load the servers and test each once, one after another. No polling. */
  checkAll: () => Promise<void>
  prune: (ids: string[]) => void
  /** The server of the NSO tab in front, so side panels can follow it. */
  activeSourceId: string | null
  setActiveSource: (id: string | null) => void
}

const UNKNOWN: NsoServerStatus = { status: 'unknown', version: null, message: null, checkedAt: null, deviceCount: null }

export const useNsoStatusStore = create<NsoStatusState>((set, get) => ({
  sources: [],
  servers: {},
  activeSourceId: null,
  setActiveSource: id => { if (get().activeSourceId !== id) set({ activeSourceId: id }) },

  setResult: (id, r) => set(state => ({
    servers: {
      ...state.servers,
      [id]: {
        ...(state.servers[id] ?? UNKNOWN),
        status: r.success ? 'ok' : 'failed',
        version: r.version,
        message: r.success ? null : r.message,
        checkedAt: Date.now(),
      },
    },
  })),

  setDeviceCount: (id, n) => set(state => ({
    servers: { ...state.servers, [id]: { ...(state.servers[id] ?? UNKNOWN), deviceCount: n } },
  })),

  prune: (ids) => set(state => {
    const keep = new Set(ids)
    return { servers: Object.fromEntries(Object.entries(state.servers).filter(([id]) => keep.has(id))) }
  }),

  loadSources: async () => {
    const sources = await listNsoSources()
    set({ sources })
    get().prune(sources.map(s => s.id))
    return sources
  },

  check: async (id) => {
    try {
      get().setResult(id, await testNsoSource(id))
    } catch (err) {
      get().setResult(id, { success: false, message: getErrorMessage(err, 'Could not reach NSO'), version: null })
    }
  },

  checkAll: async () => {
    let sources: NsoSource[]
    try {
      sources = await get().loadSources()
    } catch {
      return
    }
    for (const s of sources) await get().check(s.id)
  },
}))
