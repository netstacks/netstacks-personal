import { useEffect, useRef, useState } from 'react'
import { listNsoLinks, type NsoDeviceLink } from '../../api/nsoLinks'
import { useNsoStatusStore } from '../../stores/nsoStatusStore'
import { openNso } from './nsoEvents'
import './NsoStatusPopover.css'

interface Props {
  /** The session in the active tab, for the "this device" row. */
  activeSessionId?: string
  onClose: () => void
  onManage: () => void
}

/** Status bar popover: NSO servers with their state, and the active session's NSO device. */
export default function NsoStatusPopover({ activeSessionId, onClose, onManage }: Props) {
  const sources = useNsoStatusStore(s => s.sources)
  const servers = useNsoStatusStore(s => s.servers)
  const check = useNsoStatusStore(s => s.check)
  const [testing, setTesting] = useState<Set<string>>(new Set())
  const [link, setLink] = useState<NsoDeviceLink | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  useEffect(() => {
    setLink(null)
    if (!activeSessionId) return
    let cancelled = false
    listNsoLinks({ sessionId: activeSessionId })
      .then(list => { if (!cancelled) setLink(list[0] ?? null) })
      .catch(() => { /* no link row */ })
    return () => { cancelled = true }
  }, [activeSessionId])

  const test = async (id: string) => {
    setTesting(prev => new Set(prev).add(id))
    await check(id)
    setTesting(prev => { const next = new Set(prev); next.delete(id); return next })
  }

  const linkSource = link ? sources.find(s => s.id === link.nso_source_id) : undefined

  return (
    <div className="nso-status-popover" ref={ref} role="dialog" aria-label="Cisco NSO">
      {link && (
        <div className="nso-status-popover-link">
          <div className="nso-status-popover-info">
            <div className="nso-status-popover-name">{link.nso_device_name}</div>
            <div className="nso-status-popover-meta">This session's device on {linkSource?.name ?? 'NSO'}</div>
          </div>
          <button
            className="ns-btn ns-btn--small"
            onClick={() => { openNso({ sourceId: link.nso_source_id, view: 'devices', deviceName: link.nso_device_name }); onClose() }}
          >Show device in NSO</button>
        </div>
      )}
      <div className="nso-status-popover-list">
        {sources.length === 0 && <div className="nso-status-popover-empty">No NSO servers.</div>}
        {sources.map(s => {
          const st = servers[s.id]
          const status = testing.has(s.id) ? 'checking' : st?.status ?? 'unknown'
          const meta = [
            st?.version ? `NSO ${st.version}` : null,
            st?.deviceCount != null ? `${st.deviceCount} devices` : null,
            status === 'failed' ? st?.message : null,
          ].filter(Boolean).join(' · ')
          return (
            <div key={s.id} className="nso-status-popover-item" data-testid="nso-status-row">
              <span className={`nso-status-popover-dot ${status}`} data-testid="nso-status-dot" />
              <div className="nso-status-popover-info">
                <div className="nso-status-popover-name">{s.name}</div>
                <div className="nso-status-popover-meta" title={meta}>{meta || (status === 'unknown' ? 'Not checked yet' : '')}</div>
              </div>
              <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => void test(s.id)} disabled={testing.has(s.id)}>Test</button>
              <button className="ns-btn ns-btn--small" onClick={() => { openNso({ sourceId: s.id }); onClose() }}>Open</button>
            </div>
          )
        })}
      </div>
      <div className="nso-status-popover-footer">
        <button className="ns-btn ns-btn--ghost" onClick={() => { onManage(); onClose() }}>&#9881; Manage NSO servers…</button>
      </div>
    </div>
  )
}
