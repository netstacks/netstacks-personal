import { useEffect, useState } from 'react'
import ModalFrame from '../ModalFrame'
import Tooltip from '../Tooltip'
import { listNsoSources, type NsoSource } from '../../api/nso'
import { useSettings } from '../../hooks/useSettings'
import { getErrorMessage } from '../../api/errors'
import { NSO_OPEN_EVENT, type NsoOpenRequest } from './nsoEvents'
import NsoDevicesView from './NsoDevicesView'
import NsoServicesView from './NsoServicesView'
import './NsoDialog.css'

const CloseIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <line x1="3" y1="3" x2="11" y2="11" />
    <line x1="11" y1="3" x2="3" y2="11" />
  </svg>
)

/** Mounted once in the app shell: opens the Cisco NSO window on `openNso()`. */
export default function NsoDialogHost() {
  const { settings } = useSettings()
  const enabled = settings['integrations.nsoEnabled'] === true
  const [request, setRequest] = useState<(NsoOpenRequest & { nonce: number }) | null>(null)

  useEffect(() => {
    const onOpen = (e: Event) => {
      setRequest({ ...((e as CustomEvent<NsoOpenRequest>).detail ?? {}), nonce: Date.now() })
    }
    window.addEventListener(NSO_OPEN_EVENT, onOpen)
    return () => window.removeEventListener(NSO_OPEN_EVENT, onOpen)
  }, [])

  if (!enabled || !request) return null
  return <NsoDialog key={request.nonce} request={request} onClose={() => setRequest(null)} />
}

function NsoDialog({ request, onClose }: { request: NsoOpenRequest; onClose: () => void }) {
  const [sources, setSources] = useState<NsoSource[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sourceId, setSourceId] = useState(request.sourceId ?? '')
  const [view, setView] = useState<'devices' | 'services'>(request.view ?? 'devices')

  useEffect(() => {
    let cancelled = false
    listNsoSources()
      .then(list => {
        if (cancelled) return
        setSources(list)
        setSourceId(prev => (prev && list.some(s => s.id === prev) ? prev : list[0]?.id ?? ''))
      })
      .catch(err => { if (!cancelled) { setSources([]); setError(getErrorMessage(err, 'Could not load NSO sources')) } })
    return () => { cancelled = true }
  }, [])

  return (
    <ModalFrame id="nso" onDismiss={onClose} clickOutside={false} className="nso-dialog" label="Cisco NSO" minSize={{ width: 640, height: 420 }}>
      <div className="nso-header">
        <h3>Cisco NSO</h3>
        {sources && sources.length > 0 && (
          <select className="ns-select nso-source-select" aria-label="NSO server" value={sourceId} onChange={e => setSourceId(e.target.value)}>
            {sources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <div className="nso-tabs" role="tablist" aria-label="NSO view">
          <button role="tab" aria-selected={view === 'devices'} className={`nso-tab${view === 'devices' ? ' is-active' : ''}`} onClick={() => setView('devices')}>Devices</button>
          <button role="tab" aria-selected={view === 'services'} className={`nso-tab${view === 'services' ? ' is-active' : ''}`} onClick={() => setView('services')}>Services</button>
        </div>
        <span className="nso-header-spacer" />
        <Tooltip label="Close">
          <button className="ns-btn ns-btn--ghost ns-icon-btn" onClick={onClose} aria-label="Close"><CloseIcon /></button>
        </Tooltip>
      </div>
      <div className="nso-body">
        {error && <div className="nso-error" role="alert">{error}</div>}
        {sources === null ? (
          <p className="form-hint">Loading…</p>
        ) : sources.length === 0 ? (
          <p className="form-hint">No NSO server is set up yet. Add one under Settings → Integrations → Cisco NSO.</p>
        ) : !sourceId ? null : view === 'devices' ? (
          <NsoDevicesView key={sourceId} sourceId={sourceId} deviceHint={request.device} />
        ) : (
          <NsoServicesView key={sourceId} sourceId={sourceId} />
        )}
      </div>
    </ModalFrame>
  )
}
