import { useMemo, useState } from 'react'
import ModalFrame from '../../ModalFrame'
import { createNsoLink } from '../../../api/nsoLinks'
import type { NsoDevice } from '../../../api/nso'
import { matchSessionsForDevice } from '../../../lib/nsoDevice'
import { getErrorMessage } from '../../../api/errors'
import type { LinkableSession } from './NsoLinkSessionDialog'

interface Props {
  sourceId: string
  /** NSO devices with no link yet. */
  devices: NsoDevice[]
  /** Sessions with no link yet on this NSO server. */
  sessions: LinkableSession[]
  onClose: () => void
}

interface Proposal { device: NsoDevice; candidates: LinkableSession[]; sessionId: string; checked: boolean; confident: boolean }

/** Propose a session for every unlinked device (by name, then address, then short name). */
export default function NsoAutoLinkDialog({ sourceId, devices, sessions, onClose }: Props) {
  const initial = useMemo<Proposal[]>(() => devices.flatMap(d => {
    const m = matchSessionsForDevice(sessions, d)
    if (m.candidates.length === 0) return []
    return [{ device: d, candidates: m.candidates, sessionId: m.best?.id ?? '', checked: !!m.best, confident: !!m.best }]
  }), [devices, sessions])
  const [rows, setRows] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ created: number; failed: { device: string; error: string }[] } | null>(null)

  const update = (name: string, patch: Partial<Proposal>) =>
    setRows(prev => prev.map(r => (r.device.name === name ? { ...r, ...patch } : r)))

  const chosen = rows.filter(r => r.checked && r.sessionId)

  const confirm = async () => {
    setBusy(true)
    let created = 0
    const failed: { device: string; error: string }[] = []
    for (const r of chosen) {
      try {
        await createNsoLink({ session_id: r.sessionId, nso_source_id: sourceId, nso_device_name: r.device.name, link_method: 'match' })
        created++
      } catch (err) {
        failed.push({ device: r.device.name, error: getErrorMessage(err, 'failed') })
      }
    }
    setResult({ created, failed })
    setBusy(false)
  }

  const unmatched = devices.length - rows.length

  return (
    <ModalFrame id="nso-auto-link" onDismiss={onClose} dismissEnabled={!busy} className="nso-dialog-frame nso-dialog-frame--wide" label="Auto-link devices to sessions">
      <div className="nso-dialog-frame-head"><h3>Auto-link devices to sessions</h3></div>
      <div className="nso-dialog-frame-body">
        {result ? (
          <>
            <p>{result.created} link{result.created === 1 ? '' : 's'} created{result.failed.length ? `, ${result.failed.length} failed` : ''}.</p>
            {result.failed.length > 0 && (
              <ul className="nso-result-list">
                {result.failed.map(f => <li key={f.device}><strong>{f.device}</strong>: {f.error}</li>)}
              </ul>
            )}
          </>
        ) : rows.length === 0 ? (
          <p className="form-hint">No unlinked session matches an unlinked device by name or address.</p>
        ) : (
          <>
            <p className="form-hint">
              Matched by name, then address, then short name. Devices with more than one match start unchecked: choose the session first.
              {unmatched > 0 && ` ${unmatched} unlinked device${unmatched === 1 ? ' has' : 's have'} no match.`}
            </p>
            <div className="nso-table-wrap">
              <table className="nso-table">
                <thead><tr><th /><th>NSO device</th><th>Session</th></tr></thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.device.name}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Link ${r.device.name}`}
                          checked={r.checked}
                          disabled={!r.sessionId}
                          onChange={e => update(r.device.name, { checked: e.target.checked })}
                        />
                      </td>
                      <td>{r.device.name}<div className="nso-pick-meta">{r.device.address}</div></td>
                      <td>
                        {r.confident ? (
                          <>{r.candidates[0].name}<div className="nso-pick-meta">{r.candidates[0].host}</div></>
                        ) : (
                          <div className="nso-auto-link-pick">
                            <select
                              className="ns-select"
                              aria-label={`Session for ${r.device.name}`}
                              value={r.sessionId}
                              onChange={e => update(r.device.name, { sessionId: e.target.value, checked: !!e.target.value })}
                            >
                              <option value="">Choose…</option>
                              {r.candidates.map(s => <option key={s.id} value={s.id}>{s.name} ({s.host})</option>)}
                            </select>
                            <span className="nso-badge nso-badge--warning">{r.candidates.length === 1 ? 'similar name' : `${r.candidates.length} matches`}</span>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      <div className="nso-dialog-frame-foot">
        {result ? (
          <button className="ns-btn ns-btn--primary" onClick={onClose}>Done</button>
        ) : (
          <>
            <button className="ns-btn ns-btn--ghost" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="ns-btn ns-btn--primary" onClick={() => void confirm()} disabled={busy || chosen.length === 0}>
              {busy ? 'Linking…' : `Link ${chosen.length}`}
            </button>
          </>
        )}
      </div>
    </ModalFrame>
  )
}
