import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listNsoInstances, listNsoServicePoints, listNsoSources, type NsoServicePoint, type NsoSource } from '../../api/nso'
import { keypathWithKeys } from '../../lib/nsoSchema'
import { getErrorMessage } from '../../api/errors'
import { copyToClipboard } from '../../lib/clipboard'
import ContextMenu, { type MenuItem } from '../ContextMenu'
import Tooltip from '../Tooltip'
import { showToast } from '../Toast'
import { NSO_SERVICES_CHANGED_EVENT, NSO_SOURCES_CHANGED_EVENT, openNso } from './nsoEvents'
import './NsoServicesPanel.css'
import { useNsoStatusStore } from '../../stores/nsoStatusStore'

const SOURCE_KEY = 'nso.servicesPanel.sourceId'

type Instances = string[][] | 'loading' | { error: string }

const serviceName = (p: NsoServicePoint) => p.path.split('/').filter(Boolean).pop()?.replace(/^[^:]*:/, '') ?? p.path
const instanceLabel = (keys: string[]) => keys.join(' ')

const RefreshIcon = (
  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M13 8a5 5 0 1 1-1.5-3.5M13 2.5v3h-3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

/**
 * Left-panel browser for NSO services and their instances. It only browses:
 * everything opens in the NSO tab, where dry-run and commit live.
 */
export default function NsoServicesPanel() {
  const [sources, setSources] = useState<NsoSource[] | null>(null)
  const [sourceId, setSourceId] = useState<string>(() => localStorage.getItem(SOURCE_KEY) ?? '')
  const [points, setPoints] = useState<NsoServicePoint[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [instances, setInstances] = useState<Map<string, Instances>>(new Map())
  const [reloadSeq, setReloadSeq] = useState(0)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)
  // Bumped on every server switch / reload so late instance replies are dropped.
  const generation = useRef(0)

  // Servers
  useEffect(() => {
    let cancelled = false
    const load = () => {
      listNsoSources()
        .then(list => {
          if (cancelled) return
          setSources(list)
          setSourceId(prev => (prev && list.some(s => s.id === prev) ? prev : list[0]?.id ?? ''))
        })
        .catch(err => { if (!cancelled) { setSources([]); setError(getErrorMessage(err, 'Could not load NSO servers')) } })
    }
    load()
    window.addEventListener(NSO_SOURCES_CHANGED_EVENT, load)
    return () => { cancelled = true; window.removeEventListener(NSO_SOURCES_CHANGED_EVENT, load) }
  }, [])

  useEffect(() => { if (sourceId) localStorage.setItem(SOURCE_KEY, sourceId) }, [sourceId])

  // Follow the NSO tab in front.
  const activeSourceId = useNsoStatusStore(state => state.activeSourceId)
  useEffect(() => {
    if (activeSourceId && sources?.some(s => s.id === activeSourceId)) setSourceId(activeSourceId)
  }, [activeSourceId, sources])

  // Services of the chosen server
  useEffect(() => {
    if (!sourceId) return
    let cancelled = false
    generation.current++
    setPoints(null)
    setError(null)
    setInstances(new Map())
    setExpanded(new Set())
    listNsoServicePoints(sourceId)
      .then(list => { if (!cancelled) setPoints(list) })
      .catch(err => { if (!cancelled) { setPoints([]); setError(getErrorMessage(err, 'Could not read the service list from NSO')) } })
    return () => { cancelled = true }
  }, [sourceId, reloadSeq])

  const loadInstances = useCallback((path: string) => {
    if (!sourceId) return
    const gen = generation.current
    setInstances(prev => new Map(prev).set(path, 'loading'))
    listNsoInstances(sourceId, path)
      .then(list => { if (gen === generation.current) setInstances(prev => new Map(prev).set(path, list)) })
      .catch(err => { if (gen === generation.current) setInstances(prev => new Map(prev).set(path, { error: getErrorMessage(err, 'Could not read the instances') })) })
  }, [sourceId])

  // After a commit/delete in the tab: drop cached instances, reload the open ones.
  useEffect(() => {
    const onChanged = () => {
      setInstances(new Map())
      expanded.forEach(path => loadInstances(path))
    }
    window.addEventListener(NSO_SERVICES_CHANGED_EVENT, onChanged)
    return () => window.removeEventListener(NSO_SERVICES_CHANGED_EVENT, onChanged)
  }, [expanded, loadInstances])

  const toggle = (p: NsoServicePoint) => {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(p.path)) next.delete(p.path)
      else {
        next.add(p.path)
        if (!instances.has(p.path)) loadInstances(p.path)
      }
      return next
    })
  }

  const open = (servicePath: string, create = false) =>
    openNso({ sourceId, view: 'services', servicePath, ...(create ? { serviceMode: 'create' as const } : {}) })

  const copy = async (text: string) => {
    if (await copyToClipboard(text)) showToast('Keypath copied', 'success')
  }

  const serviceMenu = (e: React.MouseEvent, p: NsoServicePoint) => {
    e.preventDefault()
    const isList = p.keys.length > 0
    setMenu({
      x: e.clientX, y: e.clientY,
      items: [
        { id: 'open', label: 'Open', action: () => open(p.path) },
        ...(isList ? [{ id: 'new', label: 'New instance…', action: () => open(p.path, true) }] : []),
        { id: 'copy', label: 'Copy keypath', action: () => void copy(p.path) },
        ...(isList ? [{ id: 'refresh', label: 'Refresh instances', action: () => loadInstances(p.path) }] : []),
      ],
    })
  }

  const instanceMenu = (e: React.MouseEvent, path: string) => {
    e.preventDefault()
    setMenu({
      x: e.clientX, y: e.clientY,
      items: [
        { id: 'open', label: 'Open', action: () => open(path) },
        { id: 'copy', label: 'Copy keypath', action: () => void copy(path) },
      ],
    })
  }

  const q = filter.trim().toLowerCase()
  const rows = useMemo(() => (points ?? []).map(p => {
    const inst = instances.get(p.path)
    const list = Array.isArray(inst) ? inst : null
    const nameHit = !q || serviceName(p).toLowerCase().includes(q) || p.path.toLowerCase().includes(q)
    const instHits = list ? (q && !nameHit ? list.filter(k => instanceLabel(k).toLowerCase().includes(q)) : list) : null
    const visible = nameHit || (instHits !== null && instHits.length > 0)
    return { p, inst, instHits, visible, forceOpen: !!q && !nameHit && !!instHits?.length }
  }), [points, instances, q])

  if (sources !== null && sources.length === 0) {
    return (
      <div className="nso-services-panel">
        <div className="nso-services-panel-empty">No NSO server is set up. Add one under Settings → Integrations → Cisco NSO.</div>
      </div>
    )
  }

  return (
    <div className="nso-services-panel" data-testid="nso-services-panel">
      <div className="nso-services-panel-toolbar">
        {sources && sources.length > 1 && (
          <select className="ns-select nso-services-panel-source" aria-label="NSO server" value={sourceId} onChange={e => setSourceId(e.target.value)}>
            {sources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <input
          type="search"
          className="ns-input nso-services-panel-search"
          aria-label="Filter services"
          placeholder="Filter services and instances"
          value={filter}
          onChange={e => setFilter(e.target.value)}
        />
        <Tooltip label="Refresh"><button className="ns-btn ns-btn--ghost ns-icon-btn" aria-label="Refresh" onClick={() => setReloadSeq(n => n + 1)} disabled={points === null}>
          {RefreshIcon}
        </button></Tooltip>
      </div>

      {error ? (
        <div className="nso-services-panel-error">
          <span>{error}</span>
          <button className="ns-btn ns-btn--small" onClick={() => setReloadSeq(n => n + 1)}>Retry</button>
        </div>
      ) : points === null ? (
        <div className="nso-services-panel-status">Reading services from NSO…</div>
      ) : points.length === 0 ? (
        <div className="nso-services-panel-empty">No services loaded in NSO.</div>
      ) : (
        <ul className="nso-services-panel-list">
          {q && points && points.length > 0 && !rows.some(r => r.visible) && (
            <li className="form-hint nso-services-panel-empty">No service or instance matches “{filter.trim()}”.</li>
          )}
          {rows.filter(r => r.visible).map(({ p, inst, instHits, forceOpen }) => {
            const isList = p.keys.length > 0
            const isOpen = isList && (expanded.has(p.path) || forceOpen)
            const name = serviceName(p)
            return (
              <li key={p.path}>
                <div className="nso-services-panel-service" onContextMenu={e => serviceMenu(e, p)}>
                  {isList ? (
                    <button className="nso-services-panel-twisty" aria-label={isOpen ? `Collapse ${name}` : `Expand ${name}`} aria-expanded={isOpen} onClick={() => toggle(p)}>
                      {isOpen ? '▾' : '▸'}
                    </button>
                  ) : <span className="nso-services-panel-twisty" aria-hidden="true" />}
                  <Tooltip label={`${p.description ? `${p.description}\n` : ''}${p.path}`}>
                    <button className="nso-services-panel-name" onClick={() => open(p.path)}>{name}</button>
                  </Tooltip>
                  {Array.isArray(inst) && <span className="nso-services-panel-count">{inst.length}</span>}
                  {isList && (
                    <Tooltip label="New instance"><button className="ns-btn ns-btn--ghost ns-icon-btn nso-services-panel-add" aria-label={`New ${name} instance`} onClick={() => open(p.path, true)}>+</button></Tooltip>
                  )}
                </div>
                {isOpen && (
                  inst === 'loading' ? <div className="nso-services-panel-note">Loading…</div>
                    : inst && !Array.isArray(inst) ? <div className="nso-services-panel-note is-error">{inst.error}</div>
                      : instHits && instHits.length === 0 ? <div className="nso-services-panel-note">No instances.</div>
                        : (
                          <ul className="nso-services-panel-instances">
                            {(instHits ?? []).map(keys => {
                              const path = keypathWithKeys(p.path, keys)
                              return (
                                <li key={path}>
                                  <button className="nso-services-panel-instance" title={path} onClick={() => open(path)} onContextMenu={e => instanceMenu(e, path)}>
                                    {instanceLabel(keys)}
                                  </button>
                                </li>
                              )
                            })}
                          </ul>
                        )
                )}
              </li>
            )
          })}
        </ul>
      )}
      <ContextMenu position={menu ? { x: menu.x, y: menu.y } : null} items={menu?.items ?? []} onClose={() => setMenu(null)} />
    </div>
  )
}
