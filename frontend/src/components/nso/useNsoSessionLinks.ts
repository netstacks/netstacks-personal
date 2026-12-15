import { useEffect, useState } from 'react'
import { listNsoSources } from '../../api/nso'
import { listNsoLinks } from '../../api/nsoLinks'
import { getCurrentMode } from '../../api/client'
import { useSettings } from '../../hooks/useSettings'
import { NSO_LINKS_CHANGED_EVENT, NSO_SOURCES_CHANGED_EVENT } from './nsoEvents'

export interface NsoSessionLink { sourceId: string; sourceName: string; device: string }

/** Every session's NSO links (sessionId → links), kept current. Empty when NSO is off. */
export function useNsoSessionLinks(): Map<string, NsoSessionLink[]> {
  const { settings } = useSettings()
  const enabled = settings['integrations.nsoEnabled'] === true && getCurrentMode() !== 'enterprise'
  const [links, setLinks] = useState<Map<string, NsoSessionLink[]>>(new Map())

  useEffect(() => {
    if (!enabled) {
      setLinks(new Map())
      return
    }
    let cancelled = false
    const load = () => {
      Promise.all([listNsoSources(), listNsoLinks()])
        .then(([sources, all]) => {
          if (cancelled) return
          const names = new Map(sources.map(s => [s.id, s.name]))
          const next = new Map<string, NsoSessionLink[]>()
          for (const l of all) {
            const entry = { sourceId: l.nso_source_id, sourceName: names.get(l.nso_source_id) ?? 'NSO', device: l.nso_device_name }
            next.set(l.session_id, [...(next.get(l.session_id) ?? []), entry])
          }
          setLinks(next)
        })
        .catch(() => { if (!cancelled) setLinks(new Map()) })
    }
    load()
    window.addEventListener(NSO_LINKS_CHANGED_EVENT, load)
    window.addEventListener(NSO_SOURCES_CHANGED_EVENT, load)
    return () => {
      cancelled = true
      window.removeEventListener(NSO_LINKS_CHANGED_EVENT, load)
      window.removeEventListener(NSO_SOURCES_CHANGED_EVENT, load)
    }
  }, [enabled])

  return links
}
