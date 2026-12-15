import { useEffect, useMemo, useState } from 'react'
import { getNsoDeviceConfigMeta, listNsoDeviceConfigSections, nsoDeviceKeypath, nsoJsonRpc, type NsoConfigSection, type NsoDevice } from '../../../api/nso'
import { instanceIdToKeypath, splitInstanceKeypath } from '../../../lib/nsoSchema'
import { overlayRuns, serviceOverlay } from '../../../lib/nsoServiceOverlay'
import NsoServiceOverlayLegend, { type OverlayService, type OverlayType } from './NsoServiceOverlayLegend'
import { getErrorMessage } from '../../../api/errors'
import { copyToClipboard } from '../../../lib/clipboard'
import { nsoConfigToSetPaths } from '../../../lib/nsoSetStyle'
import { formatXml } from '../../../languages/xmlFormat'
import { showToast } from '../../Toast'
import NsoCodeView, { type NsoCodeDecoration, type NsoCodeLanguage } from '../NsoCodeView'

type View = 'set' | 'cli' | 'xml' | 'json'
type Fetch = 'cli' | 'xml' | 'json'
const VIEWS: { id: View; label: string; title: string }[] = [
  { id: 'set', label: 'Set', title: 'One line per setting, without the NSO wrapper' },
  { id: 'cli', label: 'CLI', title: 'NSO’s structured CLI' },
  { id: 'xml', label: 'XML', title: 'NETCONF XML, formatted' },
  { id: 'json', label: 'JSON', title: 'The device configuration as JSON' },
]
const LANGUAGE: Record<View, NsoCodeLanguage> = { set: 'netcli', cli: 'netcli', xml: 'xml', json: 'json' }
const VIEW_KEY = 'nso.config.view'
const WRAP_KEY = 'nso.config.wrap'
const MAX_CHARS = 2_000_000
/** Above this many Set lines the overlay works section by section instead of on the whole config. */
const OVERLAY_FULL_LIMIT = 20_000
const COLORS = 8
const LEGEND_KEY = 'nso.overlay.height'
const LEGEND_MIN = 72
const LEGEND_MAX = 640

const storedView = (): View => {
  const v = localStorage.getItem(VIEW_KEY)
  return v === 'set' || v === 'cli' || v === 'xml' || v === 'json' ? v : 'set'
}

/** The JSON tree under the device's own `config`, without NSO's devices/device wrapper. */
function deviceConfigJson(data: unknown): unknown {
  const devices = (data as Record<string, { device?: { config?: unknown }[] }> | null)?.['tailf-ncs:devices']
  return devices?.device?.[0]?.config ?? data ?? {}
}

type Loaded = { loading: boolean; raw: string | null; error: string | null }

/** The device configuration stored in NSO (as of the last sync), via JSON-RPC show_config. */
type MetaPart = { key: string; meta: unknown; base: string[] }

export default function NsoConfigPanel({ sourceId, device, focusService }: {
  sourceId: string
  device: NsoDevice
  /** Open the service overlay on one service instance (from the device's Services tab). */
  focusService?: { id: string; seq: number }
}) {
  const [view, setView] = useState<View>(storedView)
  const [overlayOn, setOverlayOn] = useState(false)
  const [metas, setMetas] = useState<MetaPart[]>([])
  const [metaLoading, setMetaLoading] = useState<Set<string>>(new Set())
  const [metaError, setMetaError] = useState<string | null>(null)
  const [sections, setSections] = useState<NsoConfigSection[] | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string> | null>(null)
  const [onlyOwned, setOnlyOwned] = useState(false)
  const [selection, setSelection] = useState<{ from: number; to: number } | null>(null)
  const [legendHeight, setLegendHeight] = useState(() => Number(localStorage.getItem(LEGEND_KEY)) || 180)
  useEffect(() => { localStorage.setItem(LEGEND_KEY, String(legendHeight)) }, [legendHeight])
  const clampLegend = (h: number) => Math.round(Math.max(LEGEND_MIN, Math.min(LEGEND_MAX, h)))
  const startLegendDrag = (e: React.MouseEvent) => {
    e.preventDefault()
    const y0 = e.clientY
    const h0 = legendHeight
    const move = (ev: MouseEvent) => setLegendHeight(clampLegend(h0 + ev.clientY - y0))
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); document.body.style.cursor = '' }
    document.body.style.cursor = 'row-resize'
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }
  const [wrap, setWrap] = useState(() => localStorage.getItem(WRAP_KEY) === '1')
  const fetchAs: Fetch = view === 'set' ? 'cli' : view
  // Raw text per fetched format, so Set ↔ CLI does not read NSO again.
  const [loaded, setLoaded] = useState<Partial<Record<Fetch, Loaded>>>({})
  const current = loaded[fetchAs]

  useEffect(() => { setLoaded({}); setMetas([]); setSections(null); setMetaError(null) }, [sourceId, device.name])
  useEffect(() => {
    if (!focusService) return
    setView('set'); setOverlayOn(true); setSelectedIds(new Set([focusService.id]))
  }, [focusService?.seq]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { localStorage.setItem(VIEW_KEY, view) }, [view])
  useEffect(() => { localStorage.setItem(WRAP_KEY, wrap ? '1' : '0') }, [wrap])

  useEffect(() => {
    if (current) return
    let cancelled = false
    const put = (v: Loaded) => { if (!cancelled) setLoaded(prev => ({ ...prev, [fetchAs]: v })) }
    put({ loading: true, raw: null, error: null })
    nsoJsonRpc(sourceId, [{ method: 'show_config', params: { path: `${nsoDeviceKeypath(device.name)}/config`, result_as: fetchAs } }])
      .then(([r]) => {
        if (!r?.ok) {
          const msg = r?.error || 'NSO did not return the configuration'
          put({ loading: false, raw: null, error: /access denied|permission/i.test(msg) ? 'Your NSO user may not read this device’s configuration.' : msg })
          return
        }
        const res = (r.result ?? {}) as { config?: unknown; data?: unknown }
        put({ loading: false, raw: fetchAs === 'json' ? JSON.stringify(deviceConfigJson(res.data), null, 2) : String(res.config ?? ''), error: null })
      })
      .catch(err => put({ loading: false, raw: null, error: getErrorMessage(err, 'Could not read the configuration') }))
    return () => { cancelled = true }
    // `current` is read only to skip a format already loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceId, device.name, fetchAs])

  const setPaths = useMemo(() => (view === 'set' && current?.raw != null ? nsoConfigToSetPaths(current.raw) : null), [current?.raw, view])
  const overlayActive = overlayOn && view === 'set' && !!setPaths
  const sectionMode = overlayActive && setPaths!.length > OVERLAY_FULL_LIMIT

  const fetchMeta = async (key: string, section?: NsoConfigSection) => {
    setMetaLoading(prev => new Set(prev).add(key))
    setMetaError(null)
    try {
      const meta = await getNsoDeviceConfigMeta(sourceId, device.name, section?.restconf)
      setMetas(prev => [...prev.filter(m => m.key !== key), { key, meta, base: section?.base ?? [] }])
    } catch (err) {
      setMetaError(getErrorMessage(err, 'Could not read the service metadata from NSO'))
    } finally {
      setMetaLoading(prev => { const n = new Set(prev); n.delete(key); return n })
    }
  }
  // Whole config: one read when the overlay is turned on.
  useEffect(() => {
    if (overlayActive && !sectionMode && metas.length === 0 && metaLoading.size === 0 && !metaError) void fetchMeta('*')
  }, [overlayActive, sectionMode]) // eslint-disable-line react-hooks/exhaustive-deps
  // Large config: list its sections instead.
  useEffect(() => {
    if (!sectionMode || sections) return
    listNsoDeviceConfigSections(sourceId, device.name).then(setSections).catch(err => { setSections([]); setMetaError(getErrorMessage(err, 'Could not read the configuration sections')) })
  }, [sectionMode]) // eslint-disable-line react-hooks/exhaustive-deps

  // Owners per Set line, merged over every part read so far.
  const overlay = useMemo(() => {
    if (!overlayActive || metas.length === 0) return null
    const ids: string[] = []
    const at = new Map<string, number>()
    const lineOwners: number[][] = setPaths!.map(() => [])
    const unmatched = { count: 0, examples: [] as string[] }
    for (const m of metas) {
      const o = serviceOverlay(setPaths!, m.meta, m.base)
      unmatched.count += o.unmatched.count
      unmatched.examples.push(...o.unmatched.examples.slice(0, 5 - unmatched.examples.length))
      const map = o.services.map(id => { let n = at.get(id); if (n === undefined) { n = ids.length; ids.push(id); at.set(id, n) } return n })
      o.lineOwners.forEach((owners, i) => { for (const x of owners) { const g = map[x]; if (!lineOwners[i].includes(g)) lineOwners[i].push(g) } })
    }
    const counts = ids.map(() => 0)
    let owned = 0
    for (const owners of lineOwners) { if (owners.length) owned++; for (const o of owners) counts[o]++ }
    const byType = new Map<string, OverlayService[]>()
    ids.forEach((id, index) => {
      const kp = instanceIdToKeypath(id)
      const { base, keys } = splitInstanceKeypath(kp)
      const typeName = base.split('/').pop()!.split(':').pop()!
      byType.set(base, [...(byType.get(base) ?? []), { index, id, type: base, typeName, label: keys ? keys.join(' ') : kp, lines: counts[index] }])
    })
    const types: OverlayType[] = [...byType.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([base, services], i) => {
      const members = new Set(services.map(s => s.index))
      return {
        base, name: services[0].typeName, color: i % COLORS,
        services: services.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
        lines: lineOwners.reduce((n, o) => (o.some(x => members.has(x)) ? n + 1 : n), 0),
      }
    })
    const colorOf = new Map<number, number>()
    for (const t of types) for (const sv of t.services) colorOf.set(sv.index, t.color)
    return { ids, lineOwners, types, owned, colorOf, at, unmatched }
  }, [overlayActive, metas, setPaths])

  const selected = useMemo(() => {
    if (!overlay || !selectedIds) return null
    return new Set([...selectedIds].map(id => overlay.at.get(id)).filter((n): n is number => n !== undefined))
  }, [overlay, selectedIds])

  // Lines shown (all, or only owned ones) and the highlights on them.
  const shownLines = useMemo(() => {
    if (!overlay || !onlyOwned) return null
    const keep: number[] = []
    overlay.lineOwners.forEach((o, i) => { if (o.some(x => !selected || selected.has(x))) keep.push(i) })
    return keep
  }, [overlay, onlyOwned, selected])

  const decorations: NsoCodeDecoration[] | undefined = useMemo(() => {
    if (!overlay) return undefined
    const owners = shownLines ? shownLines.map(i => overlay.lineOwners[i]) : overlay.lineOwners
    const describe = (o: number[]) => o.map(x => `\`${instanceIdToKeypath(overlay.ids[x])}\``).join('  \n')
    return overlayRuns(owners, selected ?? undefined).map(r => {
      const c = overlay.colorOf.get(r.owners[0]) ?? 0
      const shared = r.owners.length > 1
      return {
        start: r.start, end: r.end,
        className: `nso-own nso-own--c${c}${shared ? ' nso-own--shared' : ''}`,
        gutterClassName: `nso-own-gutter nso-own--c${c}`,
        hover: `**Owned by ${r.owners.length > 1 ? `${r.owners.length} services` : 'service'}**  \n${describe(r.owners)}`,
        rulerColor: OVERLAY_RULER[c],
      }
    })
  }, [overlay, selected, shownLines])

  const text = useMemo(() => {
    const raw = current?.raw
    if (raw == null) return null
    const setText = () => (shownLines ? shownLines.map(i => setPaths![i]) : setPaths!).map(p => `set ${p.join(' ')}`).join('\n')
    let t = view === 'set' ? setText() : view === 'xml' ? formatXml(raw) : raw
    if (t.length > MAX_CHARS) t = `${t.slice(0, MAX_CHARS)}\n… (truncated; ${t.length.toLocaleString()} characters in total)`
    return t
  }, [current?.raw, view, setPaths, shownLines])

  const empty = text !== null && (view === 'json'
    ? text === '{}'
    : (view === 'set' ? text : text.replace(/devices\s*\{\s*device\s+\S+\s*\{\s*\}\s*\}/, '')).trim() === '')
  const lines = text ? text.split('\n').length : 0

  return (
    <div className="nso-config">
      <div className="nso-toolbar nso-config-toolbar">
        <div className="nso-segmented" role="radiogroup" aria-label="Configuration view">
          {VIEWS.map(v => (
            <button
              key={v.id}
              role="radio"
              aria-checked={view === v.id}
              className={`nso-segmented-item${view === v.id ? ' is-active' : ''}`}
              title={v.title}
              onClick={() => setView(v.id)}
            >{v.label}</button>
          ))}
        </div>
        <span className="form-hint">As stored in NSO at the last sync{lines > 0 && !empty ? ` · ${lines.toLocaleString()} lines` : ''}</span>
        <span className="nso-header-spacer" style={{ flex: 1 }} />
        <button
          className={`ns-btn ns-btn--small${overlayOn ? ' is-active nso-overlay-toggle--on' : ' ns-btn--ghost'}`}
          aria-pressed={overlayOn}
          aria-label="Show service-owned config"
          title="Highlight the lines NSO services own (Set view)"
          onClick={() => { const next = !overlayOn; setOverlayOn(next); if (next) setView('set'); else { setOnlyOwned(false); setSelectedIds(null) } }}
        >Services</button>
        <label className="nso-check">
          <input type="checkbox" checked={wrap} onChange={e => setWrap(e.target.checked)} aria-label="Wrap lines" />
          Wrap
        </label>
        <button className="ns-btn ns-btn--small ns-btn--ghost" disabled={!text || empty} onClick={() => void copyToClipboard(text ?? '').then(ok => ok && showToast('Configuration copied', 'success'))}>Copy</button>
      </div>
      {overlayActive && !empty && (
        <>
        <div className="nso-overlay-pane" style={{ height: legendHeight }}>
        <NsoServiceOverlayLegend
          unmatched={overlay?.unmatched ?? null}
          types={overlay?.types ?? []}
          ownedLines={overlay?.owned ?? 0}
          totalLines={setPaths!.length}
          instanceCount={overlay?.ids.length ?? 0}
          loading={metaLoading.size > 0 && !overlay}
          error={metaError}
          selected={selected}
          onSelect={only => setSelectedIds(only && overlay ? new Set([...only].map(i => overlay.ids[i])) : null)}
          onlyOwned={onlyOwned}
          onOnlyOwned={setOnlyOwned}
          sections={sections}
          sectionMode={sectionMode}
          loadedSections={new Set(metas.map(m => m.key))}
          loadingSections={metaLoading}
          onSection={sec => void fetchMeta(sec.restconf, sec)}
          selection={selection}
          onSelectionSections={() => {
            if (!selection || !sections) return
            const rows = shownLines ? shownLines.slice(selection.from - 1, selection.to) : Array.from({ length: selection.to - selection.from + 1 }, (_, k) => selection.from - 1 + k)
            const firsts = new Set(rows.map(i => setPaths![i]?.[0]).filter(Boolean))
            for (const sec of sections) if (firsts.has(sec.label) && !metas.some(m => m.key === sec.restconf)) void fetchMeta(sec.restconf, sec)
          }}
        />
        </div>
        <div
          className="nso-hsplit-handle"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize the service legend"
          aria-valuenow={legendHeight}
          aria-valuemin={LEGEND_MIN}
          aria-valuemax={LEGEND_MAX}
          tabIndex={0}
          title="Drag to resize · double-click to reset"
          onMouseDown={startLegendDrag}
          onDoubleClick={() => setLegendHeight(180)}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setLegendHeight(h => clampLegend(h + 24)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setLegendHeight(h => clampLegend(h - 24)) }
          }}
        ><span className="nso-hsplit-grip" aria-hidden="true" /></div>
        </>
      )}
      {!current || current.loading ? <p className="form-hint">Reading the configuration…</p>
        : current.error ? <div className="nso-error" role="alert">{current.error}</div>
          : empty ? <p className="form-hint">NSO stores no configuration for this device. Run sync-from first.</p>
            : <NsoCodeView value={text ?? ''} language={LANGUAGE[view]} path={`nso://${sourceId}/${device.name}/config.${view}${shownLines ? '.owned' : ''}`} wrap={wrap} decorations={decorations} onSelectLines={setSelection} />}
    </div>
  )
}

/** Overview-ruler colours for the overlay palette (match .nso-own--cN in NsoWorkspace.css). */
const OVERLAY_RULER = ['#4f9dff', '#3fbf7f', '#e0a33a', '#c678dd', '#ef6f6c', '#2ec4c4', '#d9d26a', '#9aa5ff']
