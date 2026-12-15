import { useEffect, useMemo, useState } from 'react'
import { listNsoDevices, listNsoSources, type NsoDevice, type NsoSource } from '../../api/nso'
import { setSessionNsoLink } from '../../api/nsoLinks'
import type { Session } from '../../api/sessions'
import { matchDevicesForSession } from '../../lib/nsoDevice'
import { getErrorMessage } from '../../api/errors'
import { openNso } from './nsoEvents'
import './nso.css'

/** sourceId → NSO device name (null = not linked). */
export type SessionNsoLinks = Record<string, string | null>

/**
 * Write the links that changed. Returns the sources that failed, with NSO's
 * or the agent's message; the session itself is already saved.
 */
export async function saveSessionNsoLinks(
  sessionId: string, initial: SessionNsoLinks, value: SessionNsoLinks,
): Promise<{ sourceId: string; error: string }[]> {
  const failed: { sourceId: string; error: string }[] = []
  for (const [sourceId, device] of Object.entries(value)) {
    if ((initial[sourceId] ?? null) === (device ?? null)) continue
    try {
      await setSessionNsoLink(sessionId, sourceId, device ?? null)
    } catch (err) {
      failed.push({ sourceId, error: getErrorMessage(err, 'Could not save the NSO link') })
    }
  }
  return failed
}

interface Props {
  session: Session
  value: SessionNsoLinks
  onChange: (v: SessionNsoLinks) => void
}

type Devices = NsoDevice[] | 'loading' | { error: string }

function SourceBlock({ source, session, device, onSet }: {
  source: NsoSource; session: Session; device: string | null; onSet: (d: string | null) => void
}) {
  const [devices, setDevices] = useState<Devices>('loading')
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<NsoDevice[] | null>(null)

  useEffect(() => {
    let cancelled = false
    listNsoDevices(source.id)
      .then(list => { if (!cancelled) setDevices(list) })
      .catch(err => { if (!cancelled) setDevices({ error: getErrorMessage(err, 'Could not load devices from NSO') }) })
    return () => { cancelled = true }
  }, [source.id])

  const list = Array.isArray(devices) ? devices : []
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (q ? list.filter(d => d.name.toLowerCase().includes(q) || d.address.toLowerCase().includes(q)) : list).slice(0, 200)
  }, [list, query])

  const findMatch = () => {
    const m = matchDevicesForSession(list, { name: session.name, host: session.host })
    if (m.best) { onSet(m.best.name); setMatches(null) }
    else setMatches(m.candidates)
  }

  return (
    <fieldset className="nso-form-group" role="group" aria-label={source.name}>
      <legend>{source.name}</legend>
      <p className="form-hint">
        {device ? <>Linked to NSO device <strong>{device}</strong>.</> : 'Not linked to a device on this server.'}
      </p>
      {devices === 'loading' ? <p className="form-hint">Loading devices…</p>
        : !Array.isArray(devices) ? <div className="nso-error">{devices.error}</div>
          : (
            <div className="nso-toolbar">
              <input className="ns-input" type="search" aria-label={`Filter ${source.name} devices`} placeholder="Filter devices" value={query} onChange={e => setQuery(e.target.value)} />
              <select className="ns-select" aria-label={`${source.name} device`} value={device ?? ''} onChange={e => onSet(e.target.value || null)}>
                <option value="">Not linked</option>
                {device && !shown.some(d => d.name === device) && <option value={device}>{device}</option>}
                {shown.map(d => <option key={d.name} value={d.name}>{d.name} ({d.address})</option>)}
              </select>
            </div>
          )}
      <div className="nso-actions-bar">
        <button type="button" className="ns-btn ns-btn--small" onClick={findMatch} disabled={!Array.isArray(devices)}>Find match</button>
        <button type="button" className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => onSet(null)} disabled={!device}>Clear</button>
        <button type="button" className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => openNso({ sourceId: source.id, view: 'devices', deviceName: device ?? undefined })} disabled={!device}>Open in NSO</button>
      </div>
      {matches && (
        matches.length === 0 ? <p className="form-hint form-hint-warning">No device matches {session.name} or {session.host}.</p> : (
          <div className="nso-chips">
            <span className="form-hint form-hint-warning">{matches.length} matches</span>
            {matches.map(d => (
              <button type="button" key={d.name} className="nso-chip" onClick={() => { onSet(d.name); setMatches(null) }}>{d.name}</button>
            ))}
          </div>
        )
      )}
    </fieldset>
  )
}

/** Session settings: which NSO device this session is, per NSO server. Saved with the session. */
export default function SessionNsoTab({ session, value, onChange }: Props) {
  const [sources, setSources] = useState<NsoSource[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    listNsoSources()
      .then(setSources)
      .catch(err => { setSources([]); setError(getErrorMessage(err, 'Could not load NSO servers')) })
  }, [])

  if (error) return <div className="nso-error">{error}</div>
  if (!sources) return <p className="form-hint">Loading NSO servers…</p>
  return (
    <div className="nso-form">
      <p className="form-hint">Link this session to its device in NSO to run live commands and NSO actions on it, and to jump between the two.</p>
      {sources.map(s => (
        <SourceBlock key={s.id} source={s} session={session} device={value[s.id] ?? null} onSet={d => onChange({ ...value, [s.id]: d })} />
      ))}
    </div>
  )
}
