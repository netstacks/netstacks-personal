import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  cliFlavorForNed, listNsoDevices, nsoDevicePath, nsoRestconf, terminalEndpoint, type NsoDevice,
} from '../../../api/nso'
import { createNsoLink, deleteNsoLink, listNsoLinks, setSessionNsoLink, type NsoDeviceLink } from '../../../api/nsoLinks'
import { createFolder, createSession, listFolders, listSessions } from '../../../api/sessions'
import { listProfiles, type CredentialProfile } from '../../../api/profiles'
import { matchDevicesForSession, matchSessionsForDevice } from '../../../lib/nsoDevice'
import { getErrorMessage } from '../../../api/errors'
import { useNsoStatusStore } from '../../../stores/nsoStatusStore'
import { showToast } from '../../Toast'
import { NSO_LINKS_CHANGED_EVENT } from '../nsoEvents'
import NsoDeviceOverview from './NsoDeviceOverview'
import NsoLivePanel from './NsoLivePanel'
import NsoActionsPanel from './NsoActionsPanel'
import NsoConfigPanel from './NsoConfigPanel'
import { parseServiceList } from '../../../lib/nsoServiceOverlay'
import NsoDeviceServicesPanel from './NsoDeviceServicesPanel'
import NsoLinkSessionDialog, { type LinkableSession } from './NsoLinkSessionDialog'
import NsoAutoLinkDialog from './NsoAutoLinkDialog'
import { useNsoDeviceModel } from './useNsoDeviceModel'
import NsoSplit from '../NsoSplit'
import { readNsoView, writeNsoView } from '../nsoViewCache'
import Tooltip from '../../Tooltip'
import { useVirtualizer } from '@tanstack/react-virtual'

const RELOAD_ICON = <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" /></svg>


/** Lists longer than this are virtualized: production has thousands of devices. */
const VIRTUAL_THRESHOLD = 200
type FlatItem = { kind: 'head'; label: string; count: number } | { kind: 'row'; device: NsoDevice }

type GroupBy = 'none' | 'ned' | 'admin'
type DetailTab = 'overview' | 'live' | 'actions' | 'config' | 'services'

interface Props {
  sourceId: string
  refreshSeq: number
  /** Select this device (by NSO name) when `focusSeq` changes. */
  focusDevice?: string
  /** Or the device behind a session (matched by name, then address). */
  deviceHint?: { name?: string; host?: string }
  focusSeq?: number
}

const lockedState = (s: string | null) => s === 'locked' || s === 'southbound-locked'

export default function NsoDevicesSection({ sourceId, refreshSeq, focusDevice, deviceHint, focusSeq }: Props) {
  const [devices, setDevices] = useState<NsoDevice[]>(() => readNsoView<NsoDevice[]>(sourceId, 'devices') ?? [])
  const [loading, setLoading] = useState(() => readNsoView(sourceId, 'devices') === undefined)
  const [error, setError] = useState<string | null>(null)
  const [links, setLinks] = useState<NsoDeviceLink[]>(() => readNsoView<NsoDeviceLink[]>(sourceId, 'links') ?? [])
  const [sessions, setSessions] = useState<LinkableSession[]>(() => readNsoView<LinkableSession[]>(sourceId, 'sessions') ?? [])
  const [filter, setFilter] = useState('')
  const [groupBy, setGroupBy] = useState<GroupBy>('none')
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [activeName, setActiveName] = useState<string | null>(null)
  const [hintMiss, setHintMiss] = useState<string | null>(null)
  /** Devices that tie for a session hint; the list shows only these until cleared. */
  const [hintCandidates, setHintCandidates] = useState<{ label: string; names: Set<string> } | null>(null)
  const appliedFocus = useRef<number | undefined>(undefined)
  const mounted = useRef(false)
  const [tab, setTab] = useState<DetailTab>('overview')
  const [localSeq, setLocalSeq] = useState(0)
  const [linkFor, setLinkFor] = useState<NsoDevice | null>(null)
  const [autoLinkOpen, setAutoLinkOpen] = useState(false)
  const [relink, setRelink] = useState<{ linkId: string; device: string } | null>(null)
  const [services, setServices] = useState<{ device: string; list: string[] } | null>(null)

  // Import as sessions
  const [importOpen, setImportOpen] = useState(false)
  const [profiles, setProfiles] = useState<CredentialProfile[]>([])
  const [profileId, setProfileId] = useState('')
  const [folderName, setFolderName] = useState('NSO')
  const [importing, setImporting] = useState(false)

  const loadLinks = useCallback(async () => {
    try {
      const list = await listNsoLinks({ sourceId })
      setLinks(list)
      writeNsoView(sourceId, 'links', list)
    } catch {
      setLinks([])
    }
  }, [sourceId])

  const loadSessions = useCallback(async () => {
    try {
      const list = (await listSessions()).map(s => ({ id: s.id, name: s.name, host: s.host }))
      setSessions(list)
      writeNsoView(sourceId, 'sessions', list)
    } catch {
      setSessions([])
    }
  }, [sourceId])

  const loadDevices = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const list = await listNsoDevices(sourceId)
      setDevices(list)
      writeNsoView(sourceId, 'devices', list)
      useNsoStatusStore.getState().setDeviceCount(sourceId, list.length)
      return list
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load devices from NSO'))
      setDevices([])
      return []
    } finally {
      setLoading(false)
    }
  }, [sourceId])

  const reloadAll = useCallback(() => {
    setLocalSeq(n => n + 1)
    void loadLinks()
    void loadSessions()
    return loadDevices()
  }, [loadDevices, loadLinks, loadSessions])

  useEffect(() => {
    setChecked(new Set())
    // First load after a remount: show what was already read. Any later
    // run (Refresh, another server) reads NSO again.
    const first = !mounted.current
    mounted.current = true
    if (first && readNsoView(sourceId, 'devices') !== undefined) return
    void loadLinks()
    void loadSessions()
    void loadDevices()
  }, [sourceId, refreshSeq, loadDevices, loadLinks, loadSessions])

  // Links and sessions change elsewhere (session settings, other tabs).
  useEffect(() => {
    const onLinks = () => void loadLinks()
    // A deleted session takes its links with it (agent-side cascade).
    const onSessions = () => { void loadSessions(); void loadLinks() }
    window.addEventListener(NSO_LINKS_CHANGED_EVENT, onLinks)
    window.addEventListener('sessions-changed', onSessions)
    return () => {
      window.removeEventListener(NSO_LINKS_CHANGED_EVENT, onLinks)
      window.removeEventListener('sessions-changed', onSessions)
    }
  }, [loadLinks, loadSessions])

  // Focus requests: a device by name, or the device behind a session. Each
  // request (focusSeq) is applied once, after the list has loaded — a later
  // refresh must not snap the view back to it.
  useEffect(() => {
    if (loading || devices.length === 0 || focusSeq === undefined || appliedFocus.current === focusSeq) return
    appliedFocus.current = focusSeq
    setHintCandidates(null)
    if (focusDevice) {
      if (devices.some(d => d.name === focusDevice)) { setActiveName(focusDevice); setTab('overview'); setHintMiss(null) }
      else setHintMiss(focusDevice)
    } else if (deviceHint && (deviceHint.name || deviceHint.host)) {
      const m = matchDevicesForSession(devices, { name: deviceHint.name ?? '', host: deviceHint.host ?? '' })
      const label = deviceHint.name || deviceHint.host || ''
      if (m.best) { setActiveName(m.best.name); setTab('overview'); setHintMiss(null) }
      else if (m.candidates.length > 0) { setHintMiss(null); setHintCandidates({ label, names: new Set(m.candidates.map(d => d.name)) }) }
      else setHintMiss(label)
    }
  }, [focusSeq, loading, devices, focusDevice, deviceHint])

  const linkByDevice = useMemo(() => new Map(links.map(l => [l.nso_device_name, l])), [links])
  const sessionById = useMemo(() => new Map(sessions.map(s => [s.id, s])), [sessions])
  const linkedSessionIds = useMemo(() => new Set(links.map(l => l.session_id)), [links])
  const unlinkedSessions = useMemo(() => sessions.filter(s => !linkedSessionIds.has(s.id)), [sessions, linkedSessionIds])
  const deviceNames = useMemo(() => new Set(devices.map(d => d.name)), [devices])
  const missingLinks = useMemo(() => (loading || error ? [] : links.filter(l => !deviceNames.has(l.nso_device_name))), [links, deviceNames, loading, error])

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const pool = hintCandidates ? devices.filter(d => hintCandidates.names.has(d.name)) : devices
    if (!q) return pool
    return pool.filter(d => {
      const linked = linkByDevice.get(d.name)
      const sessionName = linked ? sessionById.get(linked.session_id)?.name ?? '' : ''
      return [d.name, d.address, d.nedId ?? '', d.description ?? '', sessionName].some(s => s.toLowerCase().includes(q))
    })
  }, [devices, filter, linkByDevice, sessionById, hintCandidates])

  const groups = useMemo(() => {
    if (groupBy === 'none') return [{ label: null as string | null, items: visible }]
    const by = new Map<string, NsoDevice[]>()
    for (const d of visible) {
      const k = (groupBy === 'ned' ? d.nedId ?? d.nedType : d.adminState) ?? 'Unknown'
      by.set(k, [...(by.get(k) ?? []), d])
    }
    return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([label, items]) => ({ label, items }))
  }, [visible, groupBy])

  const active = devices.find(d => d.name === activeName) ?? null
  const model = useNsoDeviceModel(sourceId, active, refreshSeq * 1000 + localSeq)
  const caps = model.caps
  const showLive = !!caps && (caps.execActions.length > 0 || caps.stateNodes.length > 0)
  const showActions = !!caps && (caps.deviceActions.length > 0 || caps.liveActions.length > 0 || caps.rpcs.length > 0)
  const activeServices = services && services.device === activeName ? services.list : []
  const showServices = !!services && services.device === activeName
  const [focusService, setFocusService] = useState<{ id: string; seq: number } | undefined>(undefined)
  useEffect(() => { setFocusService(undefined) }, [activeName])

  // Services that touch the device (NSO's service-list); the tab only shows when there are some.
  useEffect(() => {
    if (!activeName) return
    let cancelled = false
    nsoRestconf(sourceId, { method: 'GET', path: `${nsoDevicePath(activeName)}?fields=service-list` })
      .then(res => {
        if (cancelled) return
        const body = (res.ok && res.data ? res.data : {}) as Record<string, unknown>
        const entry = (body['tailf-ncs:device'] as Record<string, unknown>[] | undefined)?.[0] ?? {}
        const list = entry['service-list'] ?? entry['tailf-ncs:service-list']
        setServices({ device: activeName, list: parseServiceList(list) })
      })
      .catch(() => { if (!cancelled) setServices({ device: activeName, list: [] }) })
    return () => { cancelled = true }
  }, [sourceId, activeName, refreshSeq, localSeq])
  const activeTab: DetailTab = (tab === 'live' && !showLive) || (tab === 'actions' && !showActions) || (tab === 'services' && !showServices) ? 'overview' : tab

  const allVisibleChecked = visible.length > 0 && visible.every(d => checked.has(d.name))
  const toggle = (name: string) => setChecked(prev => {
    const next = new Set(prev)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    return next
  })

  const select = (name: string) => {
    setActiveName(name)
    setHintMiss(null)
    setHintCandidates(null)
  }

  const openImport = async (only?: string) => {
    if (only) setChecked(new Set([only]))
    setImportOpen(true)
    try {
      const list = await listProfiles()
      setProfiles(list)
      if (!profileId && list.length > 0) setProfileId(list[0].id)
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not load credential profiles'), 'error')
    }
  }

  // Create sessions for the checked devices. A device already linked is left
  // alone; one that matches exactly one unlinked session is linked to it
  // instead of creating a duplicate.
  const runImport = async () => {
    if (!profileId) {
      showToast('Choose a credential profile for the new sessions', 'warning')
      return
    }
    setImporting(true)
    try {
      const [allSessions, folders] = await Promise.all([listSessions(), listFolders()])
      const free = allSessions.filter(s => !linkedSessionIds.has(s.id))
      let folderId: string | null = null
      const wanted = folderName.trim()
      if (wanted) {
        const existing = folders.find(f => f.parent_id === null && f.name.toLowerCase() === wanted.toLowerCase())
        folderId = existing ? existing.id : (await createFolder(wanted)).id
      }
      let created = 0
      let linked = 0
      let skipped = 0
      const failed: string[] = []
      for (const device of devices.filter(d => checked.has(d.name))) {
        if (linkByDevice.has(device.name)) { skipped++; continue }
        const match = matchSessionsForDevice(free, device)
        try {
          if (match.best) {
            await createNsoLink({ session_id: match.best.id, nso_source_id: sourceId, nso_device_name: device.name, link_method: 'match' })
            free.splice(free.indexOf(match.best), 1)
            linked++
            continue
          }
          if (match.candidates.length > 0 || !device.address) { skipped++; continue }
          const { protocol, port } = terminalEndpoint(device)
          const session = await createSession({
            name: device.name,
            host: device.address,
            port,
            protocol,
            profile_id: profileId,
            folder_id: folderId,
            cli_flavor: cliFlavorForNed(device.nedId),
          })
          await createNsoLink({ session_id: session.id, nso_source_id: sourceId, nso_device_name: device.name, link_method: 'import' })
          created++
        } catch {
          failed.push(device.name)
        }
      }
      window.dispatchEvent(new Event('sessions-changed'))
      const parts = [`${created} session${created === 1 ? '' : 's'} created`]
      if (linked) parts.push(`${linked} linked to existing sessions`)
      if (skipped) parts.push(`${skipped} skipped (already linked, several matching sessions, or no address)`)
      if (failed.length) parts.push(`${failed.length} failed: ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? '…' : ''}`)
      showToast(parts.join(' · '), failed.length ? 'warning' : 'success')
      if (!failed.length) {
        setImportOpen(false)
        setChecked(new Set())
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Import failed'), 'error')
    } finally {
      setImporting(false)
    }
  }

  const removeLink = async (l: NsoDeviceLink) => {
    try {
      await deleteNsoLink(l.id)
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not remove the link'), 'error')
    }
  }

  const doRelink = async (l: NsoDeviceLink, device: string) => {
    try {
      await setSessionNsoLink(l.session_id, sourceId, device, 'manual')
      setRelink(null)
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not relink'), 'error')
    }
  }

  // Up/Down walk the list in display order; Home/End jump to the ends.
  const order = useMemo(() => groups.flatMap(g => g.items.map(d => d.name)), [groups])
  const virtual = visible.length > VIRTUAL_THRESHOLD
  const listRef = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<string | null>(null)
  const flat = useMemo<FlatItem[]>(() => (virtual
    ? groups.flatMap<FlatItem>(g => [
      ...(g.label === null ? [] : [{ kind: 'head' as const, label: g.label, count: g.items.length }]),
      ...g.items.map(device => ({ kind: 'row' as const, device })),
    ])
    : []), [virtual, groups])
  const flatIndex = useMemo(() => new Map(flat.flatMap((f, i) => (f.kind === 'row' ? [[f.device.name, i] as [string, number]] : []))), [flat])
  const virtualizer = useVirtualizer({
    count: flat.length,
    getScrollElement: () => listRef.current,
    estimateSize: i => (flat[i]?.kind === 'head' ? 28 : 34),
    overscan: 12,
  })
  // Keep the selected device in view when it changes from outside the list.
  useEffect(() => {
    const i = activeName ? flatIndex.get(activeName) : undefined
    if (virtual && i !== undefined) virtualizer.scrollToIndex(i, { align: 'auto' })
  }, [virtual, activeName, flatIndex, virtualizer])
  // After a keyboard jump the target row may not exist yet: focus it once it is rendered.
  useEffect(() => {
    const name = pendingFocus.current
    if (!name) return
    const btn = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-device-row]') ?? [])].find(el => el.dataset.deviceRow === name)?.querySelector<HTMLElement>('.nso-device-row-main')
    if (btn) { btn.focus(); pendingFocus.current = null }
  })

  const onRowKey = (e: KeyboardEvent<HTMLButtonElement>, name: string) => {
    const i = order.indexOf(name)
    const to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? order.length - 1 : null
    if (to === null || to < 0 || to >= order.length) return
    e.preventDefault()
    const next = order[to]
    select(next)
    if (virtual) {
      pendingFocus.current = next
      virtualizer.scrollToIndex(flatIndex.get(next) ?? 0, { align: 'auto' })
      return
    }
    const list = (e.currentTarget.closest('.nso-device-list') ?? document) as ParentNode
    const btn = [...list.querySelectorAll<HTMLElement>('[data-device-row]')].find(el => el.dataset.deviceRow === next)?.querySelector<HTMLElement>('.nso-device-row-main')
    btn?.focus()
    btn?.scrollIntoView?.({ block: 'nearest' })
  }

  const renderRow = (d: NsoDevice) => {
    const l = linkByDevice.get(d.name)
    const s = l ? sessionById.get(l.session_id) : undefined
    return (
      <div key={d.name} data-device-row={d.name} className={`nso-device-row${d.name === activeName ? ' is-active' : ''}`}>
        <input type="checkbox" aria-label={`Select ${d.name}`} checked={checked.has(d.name)} onChange={() => toggle(d.name)} />
        <button className="nso-device-row-main" onClick={() => select(d.name)} aria-current={d.name === activeName ? 'true' : undefined} onKeyDown={e => onRowKey(e, d.name)}>
          <span className="nso-device-row-name">{d.name}</span>{' '}
          <span className="nso-device-row-meta">{d.address}{d.port ? `:${d.port}` : ''}{d.nedId ? ` · ${d.nedId}` : ''}</span>
        </button>
        {lockedState(d.adminState) && <span className="nso-badge nso-badge--warning" title="Admin state">{d.adminState}</span>}
        {l && (
          <span className="nso-badge nso-badge--link" title="Linked NetStacks session">{s?.name ?? 'missing session'}</span>
        )}
      </div>
    )
  }

  return (
    <>
    <NsoSplit id="devices" defaultWidth={340} minWidth={240} minSecond={420}>
      <div className="nso-pane nso-pane--list nso-pane--fixed">
        <div className="nso-toolbar">
          <input className="ns-input" type="search" placeholder="Filter devices" aria-label="Filter devices" value={filter} onChange={e => setFilter(e.target.value)} />
          <select className="ns-select nso-toolbar-select" aria-label="Group devices by" value={groupBy} onChange={e => setGroupBy(e.target.value as GroupBy)}>
            <option value="none">No grouping</option>
            <option value="ned">By NED</option>
            <option value="admin">By admin state</option>
          </select>
          <Tooltip label="Reload devices from NSO"><button className="ns-btn ns-btn--ghost ns-icon-btn" aria-label="Reload devices" onClick={() => void reloadAll()} disabled={loading}>{RELOAD_ICON}</button></Tooltip>
        </div>
        <div className="nso-toolbar nso-toolbar--select">
          <label className="nso-check-all">
            <input
              type="checkbox"
              aria-label="Select all shown devices"
              checked={allVisibleChecked}
              onChange={() => setChecked(prev => {
                const next = new Set(prev)
                visible.forEach(d => (allVisibleChecked ? next.delete(d.name) : next.add(d.name)))
                return next
              })}
            />
            <span className="form-hint">
              {visible.length === devices.length ? `${devices.length.toLocaleString()} devices` : `${visible.length.toLocaleString()} of ${devices.length.toLocaleString()} devices`}
              {checked.size > 0 ? ` · ${checked.size.toLocaleString()} selected` : ''}
            </span>
          </label>
          <button className="ns-btn ns-btn--small" onClick={() => void openImport()} disabled={checked.size === 0 || importOpen}>Import as sessions…</button>
          <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => setAutoLinkOpen(true)} disabled={loading || devices.length === 0}>Auto-link all…</button>
        </div>
        {importOpen && (
          <div className="nso-import">
            <div className="form-group">
              <label htmlFor="nso-import-profile">Credential profile</label>
              <select id="nso-import-profile" className="ns-select" value={profileId} onChange={e => setProfileId(e.target.value)} disabled={importing}>
                {profiles.length === 0 && <option value="">No credential profiles yet</option>}
                {profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <p className="form-hint">NSO does not hand out device passwords, so the sessions log in with this profile. A device that matches one existing session is linked to it instead.</p>
            </div>
            <div className="form-group">
              <label htmlFor="nso-import-folder">Folder</label>
              <input id="nso-import-folder" className="ns-input" value={folderName} onChange={e => setFolderName(e.target.value)} disabled={importing} placeholder="No folder" />
            </div>
            <div className="nso-actions-bar">
              <button className="ns-btn ns-btn--small ns-btn--primary" onClick={() => void runImport()} disabled={importing || !profileId || checked.size === 0}>
                {importing ? 'Importing…' : `Import ${checked.size} device${checked.size === 1 ? '' : 's'}`}
              </button>
              <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => setImportOpen(false)} disabled={importing}>Cancel</button>
            </div>
          </div>
        )}
        {error && <div className="nso-error" role="alert">{error}</div>}
        {hintMiss && !error && !loading && (
          <p className="form-hint form-hint-warning">No NSO device matches “{hintMiss}”. Pick it from the list.</p>
        )}
        {hintCandidates && !loading && (
          <p className="form-hint form-hint-warning">
            {hintCandidates.names.size} NSO devices match “{hintCandidates.label}”. Choose the right one.{' '}
            <button className="nso-link" onClick={() => setHintCandidates(null)}>Show all devices</button>
          </p>
        )}
        {loading ? (
          <p className="form-hint">Loading devices from NSO…</p>
        ) : devices.length === 0 && !error ? (
          <p className="form-hint">NSO has no devices.</p>
        ) : (
          <div className="nso-device-list" ref={listRef}>
            {virtual ? (
              <div style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%', flexShrink: 0 }}>
                {virtualizer.getVirtualItems().map(v => {
                  const item = flat[v.index]
                  if (!item) return null
                  return (
                    <div
                      key={item.kind === 'head' ? `h:${item.label}` : `r:${item.device.name}`}
                      data-index={v.index}
                      ref={virtualizer.measureElement}
                      style={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${v.start}px)` }}
                    >
                      {item.kind === 'head'
                        ? <div className="nso-device-group-head">{item.label} <span className="nso-device-group-count">{item.count}</span></div>
                        : renderRow(item.device)}
                    </div>
                  )
                })}
              </div>
            ) : groups.map(g => (
              g.label === null ? <div key="all">{g.items.map(renderRow)}</div> : (
                <div key={g.label} role="group" aria-label={g.label} className="nso-device-group">
                  <div className="nso-device-group-head">{g.label} <span className="nso-device-group-count">{g.items.length}</span></div>
                  {g.items.map(renderRow)}
                </div>
              )
            ))}
            {missingLinks.length > 0 && (
              <div role="group" aria-label="Linked, missing in NSO" className="nso-device-group">
                <div className="nso-device-group-head">Linked, missing in NSO <span className="nso-device-group-count">{missingLinks.length}</span></div>
                {missingLinks.map(l => (
                  <div key={l.id} className="nso-device-row nso-device-row--missing">
                    <div className="nso-device-row-main">
                      <span className="nso-device-row-name">{l.nso_device_name}</span>
                      <span className="nso-device-row-meta">{sessionById.get(l.session_id)?.name ?? 'missing session'}</span>
                    </div>
                    {relink?.linkId === l.id ? (
                      <select className="ns-select nso-toolbar-select" aria-label={`New NSO device for ${l.nso_device_name}`} value="" onChange={e => e.target.value && void doRelink(l, e.target.value)}>
                        <option value="">Choose device…</option>
                        {devices.filter(d => !linkByDevice.has(d.name)).map(d => <option key={d.name} value={d.name}>{d.name}</option>)}
                      </select>
                    ) : (
                      <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => setRelink({ linkId: l.id, device: l.nso_device_name })}>Relink</button>
                    )}
                    <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => void removeLink(l)}>Remove</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="nso-pane nso-pane--detail nso-pane--fixed">
        {!active ? (
          <div className="nso-empty-detail">
            <p className="nso-empty-detail-title">Choose a device</p>
            <p className="form-hint">See what NSO knows about it, run live commands, RPCs and NSO actions, read its config, and jump to its SSH session or console. Use ↑ ↓ in the list to browse.</p>
          </div>
        ) : (
          <>
            <h4 className="nso-detail-title">{active.name}</h4>
            <div className="nso-subtabs" role="tablist" aria-label="Device views">
              {([
                ['overview', 'Overview', true],
                ['live', 'Live', showLive],
                ['actions', 'Actions & RPCs', showActions],
                ['config', 'Config', true],
                ['services', activeServices.length ? `Services (${activeServices.length})` : 'Services', showServices],
              ] as [DetailTab, string, boolean][]).filter(([, , on]) => on).map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={activeTab === id}
                  className={`nso-subtab${activeTab === id ? ' is-active' : ''}`}
                  onClick={() => setTab(id)}
                >{label}</button>
              ))}
            </div>
            <div className={`nso-subtab-body nso-subtab-body--${activeTab}`}>
            {model.error && <div className="nso-error" role="alert">{model.error}</div>}

            {activeTab === 'overview' && (
              <NsoDeviceOverview
                key={active.name}
                sourceId={sourceId}
                device={active}
                link={linkByDevice.get(active.name) ?? null}
                session={(() => { const l = linkByDevice.get(active.name); return l ? sessionById.get(l.session_id) ?? null : null })()}
                matchCount={matchSessionsForDevice(unlinkedSessions, active).candidates.length}
                caps={caps}
                capsLoading={model.loading}
                onLink={() => setLinkFor(active)}
                onCreateSession={() => void openImport(active.name)}
              />
            )}
            {activeTab === 'live' && caps && <NsoLivePanel key={active.name} sourceId={sourceId} device={active} model={model} />}
            {activeTab === 'actions' && caps && <NsoActionsPanel key={active.name} sourceId={sourceId} device={active} model={model} />}
            {activeTab === 'config' && <NsoConfigPanel key={active.name} sourceId={sourceId} device={active} focusService={focusService} />}
            {activeTab === 'services' && <NsoDeviceServicesPanel sourceId={sourceId} device={activeName ?? undefined} services={activeServices} onShowInConfig={id => { setFocusService({ id, seq: Date.now() }); setTab('config') }} />}
            </div>
          </>
        )}
      </div>
    </NsoSplit>

      {linkFor && (
        <NsoLinkSessionDialog sourceId={sourceId} device={linkFor} sessions={unlinkedSessions} onClose={() => setLinkFor(null)} />
      )}
      {autoLinkOpen && (
        <NsoAutoLinkDialog
          sourceId={sourceId}
          devices={devices.filter(d => !linkByDevice.has(d.name))}
          sessions={unlinkedSessions}
          onClose={() => setAutoLinkOpen(false)}
        />
      )}
    </>
  )
}
