import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { listNsoSources, testNsoSource, type NsoSource } from '../../../api/nso'
import { listApiResources } from '../../../api/quickActions'
import { nsoAccess, type NsoAccess } from '../../../lib/nsoAccess'
import { openExternalUrl } from '../../../lib/openExternal'
import { getErrorMessage } from '../../../api/errors'
import { useNsoStatusStore } from '../../../stores/nsoStatusStore'
import NsoDevicesSection from './NsoDevicesSection'
import NsoServicesView from '../NsoServicesView'
import NsoExplorerSection from './NsoExplorerSection'
import NsoTransactionSection from './NsoTransactionSection'
import { clearNsoViewCache } from '../nsoViewCache'
import '../nso.css'
import './NsoWorkspace.css'

export type NsoSection = 'devices' | 'services' | 'explorer' | 'transaction'

export interface NsoFocus {
  section: NsoSection
  /** Select this NSO device by name. */
  device?: string
  /** Select the NSO device behind a session (matched by name, then address). */
  deviceHint?: { name?: string; host?: string }
  /** Services: open this service or instance keypath. */
  servicePath?: string
  /** Services: start an empty create form for `servicePath`. */
  serviceMode?: 'create'
  /** Changes on every request so the same focus can be applied again. */
  focusSeq: number
}

interface Props {
  sourceId: string
  focus?: NsoFocus
  onTitleChange: (title: string) => void
  /** Switch this tab to another NSO server (shown when there are several). */
  onSourceChange?: (sourceId: string, section: NsoSection) => void
}

const SECTIONS: { id: NsoSection; label: string; icon: React.ReactNode }[] = [
  {
    id: 'devices', label: 'Devices',
    icon: <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.3"><rect x="2" y="3" width="12" height="4" rx="1" /><rect x="2" y="9" width="12" height="4" rx="1" /><circle cx="4.5" cy="5" r=".6" fill="currentColor" /><circle cx="4.5" cy="11" r=".6" fill="currentColor" /></svg>,
  },
  {
    id: 'services', label: 'Services',
    icon: <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M8 2l5.5 3v6L8 14l-5.5-3V5z" /><path d="M2.5 5L8 8l5.5-3M8 8v6" /></svg>,
  },
  {
    id: 'explorer', label: 'Explorer',
    icon: <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M3 2v12M3 4h4M3 8h4M7 8h0M3 12h4" /><rect x="8" y="2.5" width="5" height="3" rx=".5" /><rect x="8" y="6.5" width="5" height="3" rx=".5" /><rect x="8" y="10.5" width="5" height="3" rx=".5" /></svg>,
  },
  {
    id: 'transaction', label: 'Transaction',
    icon: <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M4 2h6l3 3v9H4z" /><path d="M10 2v3h3M6.5 8.5l-1.5 1.5 1.5 1.5M9.5 8.5l1.5 1.5-1.5 1.5" /></svg>,
  },
]

/**
 * The Cisco NSO tab: one per NSO server. Devices, Services, the model
 * Explorer and Transaction (paste JSON/XML); everything shown is read from the NSO server's own models.
 */
export default function NsoWorkspace({ sourceId, focus, onTitleChange, onSourceChange }: Props) {
  const [section, setSection] = useState<NsoSection>(focus?.section ?? 'devices')
  // Sections stay mounted once opened, so switching back keeps their state.
  const [visited, setVisited] = useState<Set<NsoSection>>(() => new Set([focus?.section ?? 'devices']))
  useEffect(() => { setVisited(v => (v.has(section) ? v : new Set(v).add(section))) }, [section])
  const [name, setName] = useState<string>('')
  const [status, setStatus] = useState<{ state: 'checking' | 'ok' | 'failed'; version: string | null; message: string | null }>({ state: 'checking', version: null, message: null })
  const [refreshSeq, setRefreshSeq] = useState(0)
  const [sources, setSources] = useState<{ id: string; name: string }[]>([])
  const [bannerDismissed, setBannerDismissed] = useState(false)
  const [access, setAccess] = useState<NsoAccess | null>(null)
  const tabRefs = useRef<Record<NsoSection, HTMLDivElement | null>>({ devices: null, services: null, explorer: null, transaction: null })

  useEffect(() => {
    let cancelled = false
    listNsoSources()
      .then(list => {
        const src = list.find(s => s.id === sourceId)
        if (!cancelled) setSources(list.map(s => ({ id: s.id, name: s.name })))
        if (!cancelled && src) {
          setName(src.name)
          onTitleChange(`NSO: ${src.name}`)
          void resolveAccess(src).then(a => { if (!cancelled) setAccess(a) })
        }
      })
      .catch(() => { /* the title stays as opened */ })
    return () => { cancelled = true }
    // onTitleChange is a fresh closure on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceId])

  const openCli = () => {
    if (!access?.cli) return
    window.dispatchEvent(new CustomEvent('netstacks:quick-connect', { detail: { ...access.cli, title: `NSO CLI: ${name}` } }))
  }

  const check = useCallback(async () => {
    setStatus(s => ({ ...s, state: 'checking' }))
    setBannerDismissed(false)
    try {
      const r = await testNsoSource(sourceId)
      useNsoStatusStore.getState().setResult(sourceId, r)
      setStatus({ state: r.success ? 'ok' : 'failed', version: r.version, message: r.success ? null : r.message })
    } catch (err) {
      setStatus({ state: 'failed', version: null, message: getErrorMessage(err, 'Could not reach NSO') })
    }
  }, [sourceId])

  useEffect(() => { void check() }, [check, refreshSeq])

  // A new focus request (palette, side panel, session menu) switches section.
  useEffect(() => {
    if (focus) setSection(focus.section)
  }, [focus?.focusSeq]) // eslint-disable-line react-hooks/exhaustive-deps

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = SECTIONS.findIndex(s => s.id === section)
    let next: number | null = null
    if (e.key === 'ArrowRight') next = (i + 1) % SECTIONS.length
    else if (e.key === 'ArrowLeft') next = (i - 1 + SECTIONS.length) % SECTIONS.length
    if (next === null) return
    e.preventDefault()
    const id = SECTIONS[next].id
    setSection(id)
    tabRefs.current[id]?.focus()
  }

  const subtitle = status.state === 'checking' ? 'Checking connection…'
    : status.version ? `NSO ${status.version}` : status.state === 'ok' ? 'Connected' : 'Not connected'

  return (
    <div className="nso-workspace" data-testid="nso-workspace">
      <div className="nso-workspace-header">
        <div className="nso-workspace-header-info">
          {onSourceChange && sources.length > 1 ? (
            <span className="nso-workspace-title">
              Cisco NSO ·{' '}
              <select className="ns-select nso-workspace-source" aria-label="NSO server" value={sourceId} onChange={e => onSourceChange(e.target.value, section)}>
                {sources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </span>
          ) : (
            <span className="nso-workspace-title">{name ? `Cisco NSO · ${name}` : 'Cisco NSO'}</span>
          )}
          <span className="nso-workspace-subtitle">{subtitle}</span>
        </div>
        <span className={`nso-workspace-status ${status.state}`}>
          <span className="nso-workspace-status-dot" />
          {status.state === 'ok' ? 'Connected' : status.state === 'failed' ? 'Error' : 'Checking'}
        </span>
        <div className="nso-workspace-header-actions">
          <button
            className="ns-btn nso-workspace-header-btn"
            aria-label="NSO CLI (SSH)"
            title={access?.cli ? `SSH to the NSO CLI at ${access.cli.host}:${access.cli.port}${access.cli.profileId ? '' : ' (you choose the credentials)'}. Set the address in Settings → Integrations → Cisco NSO.` : 'Set the NSO CLI address in Settings → Integrations → Cisco NSO'}
            disabled={!access?.cli}
            onClick={openCli}
          >CLI</button>
          <button
            className="ns-btn nso-workspace-header-btn"
            aria-label="NSO Web UI"
            title={access?.webui ? `Open NSO's Web UI: ${access.webui}` : 'Set the Web UI address in Settings → Integrations → Cisco NSO'}
            disabled={!access?.webui}
            onClick={() => { if (access?.webui) void openExternalUrl(access.webui) }}
          >Web UI</button>
          <button className="ns-btn nso-workspace-header-btn" onClick={() => { clearNsoViewCache(sourceId); setRefreshSeq(n => n + 1) }} disabled={status.state === 'checking'}>
            Refresh
          </button>
        </div>
      </div>

      {status.state === 'failed' && status.message && !bannerDismissed && (
        <div className="nso-workspace-banner error" role="alert">
          <span className="nso-workspace-banner-text">{status.message}</span>
          <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => setBannerDismissed(true)} aria-label="Dismiss">Dismiss</button>
        </div>
      )}

      <div className="nso-workspace-tabs" role="tablist" aria-label="NSO sections">
        {SECTIONS.map(s => (
          <div
            key={s.id}
            ref={el => { tabRefs.current[s.id] = el }}
            role="tab"
            aria-selected={section === s.id}
            tabIndex={section === s.id ? 0 : -1}
            className={`nso-workspace-tab${section === s.id ? ' active' : ''}`}
            onClick={() => setSection(s.id)}
            onKeyDown={onTabKey}
          >
            <span className="nso-workspace-tab-icon">{s.icon}</span>
            {s.label}
          </div>
        ))}
      </div>

      <div className="nso-workspace-content">
        {visited.has('devices') && (
          <div className="nso-workspace-pane" hidden={section !== 'devices'}>
            <NsoDevicesSection
              sourceId={sourceId}
              refreshSeq={refreshSeq}
              focusDevice={focus?.section === 'devices' ? focus.device : undefined}
              deviceHint={focus?.section === 'devices' ? focus.deviceHint : undefined}
              focusSeq={focus?.section === 'devices' ? focus.focusSeq : undefined}
            />
          </div>
        )}
        {visited.has('services') && (
          <div className="nso-workspace-pane" hidden={section !== 'services'}>
            <NsoServicesView
              key={`${sourceId}:${refreshSeq}`}
              sourceId={sourceId}
              sourceName={name || undefined}
              focusPath={focus?.section === 'services' ? focus.servicePath : undefined}
              focusSeq={focus?.focusSeq}
              focusCreate={focus?.section === 'services' && focus.serviceMode === 'create'}
            />
          </div>
        )}
        {visited.has('explorer') && (
          <div className="nso-workspace-pane" hidden={section !== 'explorer'}>
            <NsoExplorerSection sourceId={sourceId} refreshSeq={refreshSeq} sourceName={name || undefined} />
          </div>
        )}
        {visited.has('transaction') && (
          <div className="nso-workspace-pane" hidden={section !== 'transaction'}>
            <NsoTransactionSection sourceId={sourceId} sourceName={name || undefined} />
          </div>
        )}
      </div>
    </div>
  )
}

/** The NSO server's CLI and Web UI, defaulting from its API Resource. */
async function resolveAccess(src: NsoSource): Promise<NsoAccess> {
  const baseUrl = await listApiResources().then(list => list.find(r => r.id === src.api_resource_id)?.base_url ?? null).catch(() => null)
  return nsoAccess(src, baseUrl)
}
