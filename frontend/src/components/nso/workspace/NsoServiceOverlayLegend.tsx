import { useMemo, useState } from 'react'
import type { NsoConfigSection } from '../../../api/nso'

export interface OverlayService { index: number; id: string; type: string; typeName: string; label: string; lines: number }
export interface OverlayType { base: string; name: string; color: number; services: OverlayService[]; lines: number }

interface Props {
  types: OverlayType[]
  /** Owned nodes that matched no Set line (a path mismatch worth reporting). */
  unmatched: { count: number; examples: string[] } | null
  ownedLines: number
  totalLines: number
  instanceCount: number
  loading: boolean
  error: string | null
  selected: Set<number> | null
  onSelect: (only: Set<number> | null) => void
  onlyOwned: boolean
  onOnlyOwned: (v: boolean) => void
  /** Large configurations: overlay section by section. */
  sections: NsoConfigSection[] | null
  sectionMode: boolean
  loadedSections: Set<string>
  loadingSections: Set<string>
  onSection: (s: NsoConfigSection) => void
  selection: { from: number; to: number } | null
  onSelectionSections: () => void
}

const MAX_INSTANCES = 200

/** The legend and filters of the Config view's service overlay. */
export default function NsoServiceOverlayLegend(p: Props) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Set<string>>(new Set())
  const q = query.trim().toLowerCase()
  const shown = useMemo(() => p.types
    .map(t => {
      const typeHit = !q || t.name.toLowerCase().includes(q) || t.base.toLowerCase().includes(q)
      return { ...t, services: typeHit ? t.services : t.services.filter(s => s.label.toLowerCase().includes(q)) }
    })
    .filter(t => t.services.length > 0), [p.types, q])

  const isOn = (s: OverlayService) => !p.selected || p.selected.has(s.index)
  const toggleOpen = (base: string) => setOpen(prev => { const n = new Set(prev); if (n.has(base)) n.delete(base); else n.add(base); return n })

  return (
    <section className="nso-overlay" role="region" aria-label="Service overlay">
      {p.sectionMode && (
        <div className="nso-overlay-sections">
          <p className="form-hint">
            Large configuration ({p.totalLines.toLocaleString()} lines): choose the sections to overlay, or select lines in the config and overlay those.
          </p>
          <div className="nso-overlay-section-list">
            {p.sections === null ? <span className="form-hint">Reading the sections…</span> : p.sections.map(s => {
              const loaded = p.loadedSections.has(s.restconf)
              const busy = p.loadingSections.has(s.restconf)
              return (
                <button key={s.restconf} className={`nso-chip${loaded ? ' is-active' : ''}`} aria-label={`Overlay ${s.label}`} aria-pressed={loaded}
                  disabled={busy || loaded} onClick={() => p.onSection(s)} title={s.restconf}>
                  {busy ? `${s.label}…` : s.label}
                </button>
              )
            })}
            <button className="ns-btn ns-btn--small" disabled={!p.selection} onClick={p.onSelectionSections}
              title="Overlay the sections the selected lines are in">Overlay selection</button>
          </div>
        </div>
      )}

      {p.error && <div className="nso-error" role="alert">{p.error}</div>}
      {p.loading && <p className="form-hint">Reading which services own this configuration…</p>}

      {!p.loading && !p.error && (p.types.length > 0 || !p.sectionMode) && (
        <div className="nso-overlay-summary">
          {p.types.length === 0
            ? <span className="form-hint">No line {p.sectionMode ? 'in these sections ' : ''}is owned by an NSO service.</span>
            : <span>{p.ownedLines.toLocaleString()} of {p.totalLines.toLocaleString()} lines are owned by {p.instanceCount.toLocaleString()} service instance{p.instanceCount === 1 ? '' : 's'}</span>}
          <span style={{ flex: 1 }} />
          {p.types.length > 0 && (
            <>
              <label className="nso-check"><input type="checkbox" checked={p.onlyOwned} onChange={e => p.onOnlyOwned(e.target.checked)} /> Only owned lines</label>
              {p.selected && <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => p.onSelect(null)}>Show all services</button>}
            </>
          )}
        </div>
      )}

      {p.unmatched && p.unmatched.count > 0 && (
        <details className="nso-overlay-unmatched">
          <summary className="form-hint">{p.unmatched.count.toLocaleString()} owned node{p.unmatched.count === 1 ? '' : 's'} matched no line in the Set view</summary>
          <ul>{p.unmatched.examples.map(x => <li key={x}><code>{x}</code></li>)}</ul>
        </details>
      )}
      {p.types.length > 0 && (
        <>
          {(p.types.length > 1 || p.instanceCount > 6) && (
            <input className="ns-input nso-overlay-search" type="search" aria-label="Filter services" placeholder="Filter services and instances" value={query} onChange={e => setQuery(e.target.value)} />
          )}
          <div className="nso-overlay-types">
            {shown.map(t => {
              const expanded = open.has(t.base) || (!!q && t.services.length <= 20)
              const allOn = t.services.every(isOn)
              return (
                <div key={t.base} className={`nso-overlay-type${allOn ? '' : ' is-dim'}`} role="group" aria-label={`${t.name} (${t.base})`}>
                  <div className="nso-overlay-type-row">
                    <button className="nso-tree-twisty" aria-label={`${expanded ? 'Collapse' : 'Expand'} ${t.name}`} aria-expanded={expanded} onClick={() => toggleOpen(t.base)}>{expanded ? '▾' : '▸'}</button>
                    <span className={`nso-own-swatch nso-own--c${t.color}`} aria-hidden="true" />
                    <button className="nso-overlay-type-name" title={`Only ${t.base}`} onClick={() => p.onSelect(new Set(t.services.map(s => s.index)))}>{t.name}</button>
                    <span className="form-hint">{t.services.length} instance{t.services.length === 1 ? '' : 's'} · {t.lines.toLocaleString()} line{t.lines === 1 ? '' : 's'}</span>
                  </div>
                  {expanded && (
                    <ul className="nso-overlay-instances">
                      {t.services.slice(0, MAX_INSTANCES).map(s => (
                        <li key={s.id} className={isOn(s) ? undefined : 'is-dim'}>
                          <button className="nso-overlay-instance" aria-label={`Only ${s.label}`} title={s.id} onClick={() => p.onSelect(new Set([s.index]))}>
                            {s.label}<span className="form-hint"> {s.lines.toLocaleString()}</span>
                          </button>
                        </li>
                      ))}
                      {t.services.length > MAX_INSTANCES && <li className="form-hint">{(t.services.length - MAX_INSTANCES).toLocaleString()} more: narrow the filter.</li>}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}
