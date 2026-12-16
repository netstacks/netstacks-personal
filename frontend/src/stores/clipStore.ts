/**
 * Clipboard history store (docs/clipboard-history-plan.md §3).
 *
 * Every in-app copy that goes through `copyToClipboard()` lands here with its
 * provenance. In standalone mode clips are persisted by the local agent
 * (`/clips`), which also scrubs credential patterns and applies retention;
 * in enterprise mode the Controller has no clip surface, so history is
 * memory-only for the life of the window.
 */
import { featureOn } from '../features/store'
import { create } from 'zustand'
import type { Clip, ClipProvenance } from '../types/clip'
import { byteLength, countLines, detectLineEnding } from '../lib/clipText'
import { getSettings } from '../hooks/useSettings'
import { settingInt } from '../lib/clipTransforms'
import { getCurrentMode } from '../api/client'
import { logger } from '../lib/logger'
import * as api from '../api/clips'
import { useUserScopeStore } from '../lib/userScope'
import { getErrorMessage } from '../api/errors'
import { showToast } from '../components/Toast'

/** Copy-on-select fires on every mouseup; identical text within this window is one clip. */
const DEDUPE_WINDOW_MS = 2000

interface ClipState {
  /** Newest first. */
  clips: Clip[]
  loaded: boolean
  /** Set when the last /clips load failed; `loaded` stays false so the UI can offer Retry. */
  loadError: string | null
  capture: (text: string, provenance: ClipProvenance) => Promise<Clip | null>
  refresh: () => Promise<void>
  setPinned: (id: string, pinned: boolean) => Promise<void>
  remove: (id: string) => Promise<void>
  clearUnpinned: () => Promise<void>
}

/** True when the local agent persists history (standalone mode). */
const persistent = () => getCurrentMode() !== 'enterprise'

const retention = () => ({
  max: settingInt('clipboard.maxClips', 500),
  hours: settingInt('clipboard.expiryHours', 24),
})

/** Drop expired/over-cap unpinned clips; pinned clips always survive. */
export function applyRetention(clips: Clip[], now: number, max: number, hours: number): Clip[] {
  const cutoff = now - hours * 3600 * 1000
  let unpinnedKept = 0
  return clips.filter((c) => {
    if (c.pinned) return true
    if (Date.parse(c.createdAt) < cutoff) return false
    unpinnedKept += 1
    return unpinnedKept <= max
  })
}

export const useClipStore = create<ClipState>((set, get) => ({
  clips: [],
  loaded: false,
  loadError: null,

  capture: async (text, provenance) => {
    // Clipboard history off (Settings → Features): nothing is kept or sent.
    if (!featureOn('clipboard_history')) return null
    if (getSettings()['clipboard.historyEnabled'] === false) return null
    if (!text || text.trim().length === 0) return null

    const now = Date.now()
    const newest = get().clips[0]
    if (newest && newest.text === text && now - Date.parse(newest.createdAt) < DEDUPE_WINDOW_MS) {
      return newest
    }

    const { max, hours } = retention()
    const local: Clip = {
      id: crypto.randomUUID(),
      text,
      createdAt: new Date(now).toISOString(),
      provenance,
      pinned: false,
      lineEnding: detectLineEnding(text),
      bytes: byteLength(text),
      lines: countLines(text),
      redacted: false,
    }

    let clip = local
    if (persistent()) {
      try {
        // The agent scrubs credential patterns and returns the stored text.
        clip = await api.createClip({
          text,
          provenance,
          line_ending: local.lineEnding,
          retain_max: max,
          retain_hours: hours,
        })
      } catch (err) {
        logger.warn('[clipStore] persist failed, keeping clip in memory:', err)
      }
    }

    set((s) => ({ clips: applyRetention([clip, ...s.clips.filter((c) => c.id !== clip.id)], now, max, hours) }))
    return clip
  },

  refresh: async () => {
    if (!persistent()) {
      set({ loaded: true, loadError: null })
      return
    }
    try {
      const { max, hours } = retention()
      const clips = await api.listClips(max)
      set({ clips: applyRetention(clips, Date.now(), max, hours), loaded: true, loadError: null })
    } catch (err) {
      logger.warn('[clipStore] load failed:', err)
      // Stay not-loaded so the UI shows an error with Retry, not "No clips yet".
      set({ loadError: getErrorMessage(err, 'Could not load clipboard history') })
    }
  },

  setPinned: async (id, pinned) => {
    const before = get().clips
    set((s) => ({ clips: s.clips.map((c) => (c.id === id ? { ...c, pinned } : c)) }))
    if (!persistent()) return
    try {
      await api.updateClip(id, { pinned })
    } catch (err) {
      logger.warn('[clipStore] pin update failed:', err)
      set((s) => ({ clips: s.clips.map((c) => { const old = before.find((b) => b.id === id); return c.id === id && old ? { ...c, pinned: old.pinned } : c }) }))
      showToast(`Could not ${pinned ? 'pin' : 'unpin'} the clip: ${getErrorMessage(err)}`, 'error')
    }
  },

  remove: async (id) => {
    const removed = get().clips.find((c) => c.id === id)
    set((s) => ({ clips: s.clips.filter((c) => c.id !== id) }))
    if (!persistent()) return
    try {
      await api.deleteClip(id)
    } catch (err) {
      logger.warn('[clipStore] delete failed:', err)
      if (removed) set((s) => ({ clips: s.clips.some((c) => c.id === id) ? s.clips : [...s.clips, removed].sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt)) }))
      showToast(`Could not delete the clip: ${getErrorMessage(err)}`, 'error')
    }
  },

  clearUnpinned: async () => {
    const before = get().clips
    set((s) => ({ clips: s.clips.filter((c) => c.pinned) }))
    if (!persistent()) return
    try {
      await api.clearClips()
    } catch (err) {
      logger.warn('[clipStore] clear failed:', err)
      // Restore what was cleared, keeping anything captured meanwhile.
      set((s) => {
        const have = new Set(s.clips.map((c) => c.id))
        return { clips: [...s.clips, ...before.filter((c) => !have.has(c.id))].sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt)) }
      })
      showToast(`Could not clear clipboard history: ${getErrorMessage(err)}`, 'error')
    }
  },
}))

// Enterprise: history is memory-only and belongs to the signed-in user —
// signing out (or a change of user) drops it.
useUserScopeStore.subscribe((state, prev) => {
  if (state.scope !== prev.scope) useClipStore.setState({ clips: [], loaded: false, loadError: null })
})
