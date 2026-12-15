import { useMemo, useState } from 'react'
import ModalFrame from '../../ModalFrame'
import { setSessionNsoLink } from '../../../api/nsoLinks'
import type { NsoDevice } from '../../../api/nso'
import { matchSessionsForDevice } from '../../../lib/nsoDevice'
import { getErrorMessage } from '../../../api/errors'
import { showToast } from '../../Toast'

export interface LinkableSession { id: string; name: string; host: string }

interface Props {
  sourceId: string
  device: NsoDevice
  /** Sessions not yet linked on this NSO server. */
  sessions: LinkableSession[]
  onClose: () => void
}

/** Pick the NetStacks session that is this NSO device. */
export default function NsoLinkSessionDialog({ sourceId, device, sessions, onClose }: Props) {
  const match = useMemo(() => matchSessionsForDevice(sessions, device), [sessions, device])
  const [selected, setSelected] = useState<string>(match.best?.id ?? '')
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const matchIds = new Set(match.candidates.map(s => s.id))
    const list = q ? sessions.filter(s => s.name.toLowerCase().includes(q) || s.host.toLowerCase().includes(q)) : sessions
    // Suggested sessions first.
    return [...list].sort((a, b) => Number(matchIds.has(b.id)) - Number(matchIds.has(a.id)) || a.name.localeCompare(b.name))
  }, [sessions, query, match])

  const save = async () => {
    setSaving(true)
    try {
      await setSessionNsoLink(selected, sourceId, device.name, 'manual')
      showToast(`Linked ${device.name}`, 'success')
      onClose()
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not link the session'), 'error')
      setSaving(false)
    }
  }

  return (
    <ModalFrame id="nso-link-session" onDismiss={onClose} dismissEnabled={!saving} className="nso-dialog-frame" label={`Link ${device.name} to a session`}>
      <div className="nso-dialog-frame-head"><h3>Link {device.name} to a session</h3></div>
      <div className="nso-dialog-frame-body">
        {match.candidates.length > 1 && !match.best && (
          <p className="form-hint form-hint-warning">{match.candidates.length} matches: choose the right one.</p>
        )}
        <input className="ns-input" type="search" aria-label="Filter sessions" placeholder="Filter sessions" value={query} onChange={e => setQuery(e.target.value)} autoFocus />
        {sessions.length === 0 ? (
          <p className="form-hint">Every session is already linked to a device on this NSO server.</p>
        ) : (
          <ul className="nso-pick-list" role="radiogroup" aria-label="Sessions">
            {shown.map(s => (
              <li key={s.id}>
                <label className="nso-pick-row">
                  <input type="radio" name="nso-link-session" checked={selected === s.id} onChange={() => setSelected(s.id)} />
                  <span className="nso-pick-name">{s.name}</span>
                  <span className="nso-pick-meta">{s.host}</span>
                  {match.candidates.some(c => c.id === s.id) && <span className="nso-badge">match</span>}
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="nso-dialog-frame-foot">
        <button className="ns-btn ns-btn--ghost" onClick={onClose} disabled={saving}>Cancel</button>
        <button className="ns-btn ns-btn--primary" onClick={() => void save()} disabled={!selected || saving}>{saving ? 'Linking…' : 'Link'}</button>
      </div>
    </ModalFrame>
  )
}
