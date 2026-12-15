import { useEffect, useMemo, useState } from 'react'
import { getNsoNode, queryNsoList, showNsoConfig } from '../../../api/nso'
import { getErrorMessage } from '../../../api/errors'
import { browseNode, keypathCrumbs, listColumns, type BrowseChild, type BrowseLeaf, type BrowseNode } from '../../../lib/nsoBrowse'
import { keypathWithKeys, type NsoSchemaResult } from '../../../lib/nsoSchema'
import { nsoConfigToSet } from '../../../lib/nsoSetStyle'
import { formatXml } from '../../../languages/xmlFormat'
import { copyToClipboard } from '../../../lib/clipboard'
import { showToast } from '../../Toast'
import NsoCodeView, { type NsoCodeLanguage } from '../NsoCodeView'
import NsoActionRunner from '../NsoActionRunner'
import NsoServicesView from '../NsoServicesView'

type View = 'data' | 'set' | 'cli' | 'xml' | 'json'
const VIEWS: { id: View; label: string; title: string }[] = [
  { id: 'data', label: 'Data', title: 'Values, child nodes and list entries' },
  { id: 'set', label: 'Set', title: 'The configuration below this node as set commands' },
  { id: 'cli', label: 'CLI', title: 'The configuration below this node in NSO CLI form' },
  { id: 'xml', label: 'XML', title: 'The configuration below this node as XML' },
  { id: 'json', label: 'JSON', title: 'The configuration below this node as JSON' },
]
const VIEW_KEY = 'nso.explorer.view'
const PAGE = 100
/** Entries shown when a list is expanded in place (the full page opens with Open). */
const INLINE_PAGE = 25

interface Props {
  sourceId: string
  keypath: string
  sourceName?: string
  onNavigate: (keypath: string) => void
}

/** Read one node's schema with values; `reload` re-reads it. */
function useNode(sourceId: string, keypath: string, reload = 0) {
  const [schema, setSchema] = useState<NsoSchemaResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    setSchema(null); setError(null)
    getNsoNode(sourceId, keypath)
      .then(s => { if (!cancelled) setSchema(s) })
      .catch(err => { if (!cancelled) setError(getErrorMessage(err, 'Could not read this node from NSO')) })
    return () => { cancelled = true }
  }, [sourceId, keypath, reload])
  const node: BrowseNode | null = useMemo(() => (schema ? browseNode(schema, keypath) : null), [schema, keypath])
  return { schema, node, error }
}

/**
 * One node of NSO's data, the way NSO's web UI config editor shows it: a
 * container or list entry as its values and child nodes (which expand in
 * place), a list as a table of entries, plus the node's configuration as
 * Set, CLI, XML or JSON.
 */
export default function NsoNodeView({ sourceId, keypath, sourceName, onNavigate }: Props) {
  const [reload, setReload] = useState(0)
  const { schema, node, error } = useNode(sourceId, keypath, reload)
  const [view, setView] = useState<View>(() => {
    const v = localStorage.getItem(VIEW_KEY) as View | null
    return v && VIEWS.some(x => x.id === v) ? v : 'data'
  })
  const [configText, setConfigText] = useState<Partial<Record<View, string | { error: string }>>>({})
  const [editing, setEditing] = useState<{ create: boolean; seq: number } | null>(null)
  const [hideUnset, setHideUnset] = useState(false)

  useEffect(() => { localStorage.setItem(VIEW_KEY, view) }, [view])
  useEffect(() => { setConfigText({}) }, [sourceId, keypath, reload])

  // Configuration text views
  useEffect(() => {
    if (view === 'data' || configText[view] !== undefined || !schema) return
    let cancelled = false
    const fmt = view === 'set' ? 'cli' : view
    showNsoConfig(sourceId, keypath, fmt)
      .then(text => {
        if (cancelled) return
        const shown = view === 'set' ? (text ? nsoConfigToSet(text) : '') : view === 'xml' && text ? safeXml(text) : text
        setConfigText(prev => ({ ...prev, [view]: shown }))
      })
      .catch(err => { if (!cancelled) setConfigText(prev => ({ ...prev, [view]: { error: getErrorMessage(err, 'Could not read the configuration') } })) })
    return () => { cancelled = true }
  }, [view, sourceId, keypath, schema, configText])

  const crumbs = keypathCrumbs(keypath)
  const title = crumbs.at(-1)?.label ?? keypath
  const text = configText[view]
  const isConfig = !!node && (node.leaves.some(l => l.config && !l.isKey) || node.children.some(c => c.config) || node.kind === 'list')

  if (editing) {
    return (
      <div className="nso-node-view" data-testid="nso-node-view">
        <div className="nso-node-head">
          <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => { setEditing(null); setReload(n => n + 1) }}>← Back to {title}</button>
        </div>
        <div className="nso-node-body">
          <NsoServicesView sourceId={sourceId} sourceName={sourceName} focusPath={keypath} focusSeq={editing.seq} focusCreate={editing.create} hideList />
        </div>
      </div>
    )
  }

  return (
    <div className="nso-node-view" data-testid="nso-node-view">
      <div className="nso-node-head">
        <nav className="nso-crumbs" aria-label="Path">
          {crumbs.map((c, i) => (
            <span key={c.keypath} className="nso-crumb">
              {i > 0 && <span className="nso-crumb-sep" aria-hidden="true">›</span>}
              {i === crumbs.length - 1
                ? <span aria-current="page" className="nso-crumb-current">{c.label}</span>
                : <button className="nso-crumb-link" onClick={() => onNavigate(c.keypath)}>{c.label}</button>}
            </span>
          ))}
          <button className="nso-crumb-copy ns-btn ns-btn--ghost ns-btn--small" title="Copy keypath" onClick={() => void copyToClipboard(keypath).then(ok => ok && showToast('Keypath copied', 'success'))}>Copy path</button>
        </nav>
        <div className="nso-node-toolbar">
          {node && <span className="nso-node-kind">{node.kind === 'entry' ? 'list entry' : node.kind}</span>}
          <div className="nso-segmented" role="radiogroup" aria-label="Node view">
            {VIEWS.map(v => (
              <button key={v.id} role="radio" aria-checked={view === v.id} title={v.title}
                className={`nso-segmented-item${view === v.id ? ' is-active' : ''}`} onClick={() => setView(v.id)}>{v.label}</button>
            ))}
          </div>
          <span style={{ flex: 1 }} />
          {node?.kind === 'list' && <button className="ns-btn ns-btn--small" onClick={() => setEditing({ create: true, seq: Date.now() })}>+ New entry</button>}
          {node && node.kind !== 'list' && isConfig && <button className="ns-btn ns-btn--small" onClick={() => setEditing({ create: false, seq: Date.now() })}>Edit</button>}
          <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => setReload(n => n + 1)} disabled={!schema && !error}>Reload</button>
        </div>
        {node?.description && <p className="form-hint nso-node-desc">{node.description}</p>}
      </div>

      <div className="nso-node-body">
        {error ? <div className="nso-error" role="alert">{error}</div>
          : !node || !schema ? <p className="form-hint">Reading {keypath}…</p>
            : view !== 'data' ? (
              text === undefined ? <p className="form-hint">Reading the configuration…</p>
                : typeof text === 'object' ? <div className="nso-error" role="alert">{text.error}</div>
                  : text.trim() === '' ? <p className="form-hint">No configuration is stored below this node{node.children.every(c => !c.config) ? ' (it holds operational data only)' : ''}.</p>
                    : (
                      <>
                        <div className="nso-node-code-tools">
                          <span className="form-hint">{text.split('\n').length.toLocaleString()} lines</span>
                          <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => void copyToClipboard(text).then(ok => ok && showToast('Copied', 'success'))}>Copy</button>
                        </div>
                        <NsoCodeView value={text} language={LANG[view]} path={`nso-explorer-${view}`} />
                      </>
                    )
            ) : (
              <>
                {node.actions.length > 0 && (
                  <section className="nso-node-section">
                    <NsoActionRunner sourceId={sourceId} baseKeypath={keypath} targetLabel={title} actions={node.actions} pinned={node.actions.slice(0, 4).map(a => a.name)} onChanged={() => setReload(n => n + 1)} />
                  </section>
                )}

                {node.kind === 'list' ? (
                  <section className="nso-node-section nso-node-section--grow">
                    <ListEntries sourceId={sourceId} keypath={keypath} schema={schema} node={node} pageSize={PAGE} onNavigate={onNavigate} />
                  </section>
                ) : (
                  <section className="nso-node-section">
                    <div className="nso-node-section-head">
                      <h4 className="nso-pane-title">Values</h4>
                      {node.leaves.length > 0 && (
                        <label className="nso-check"><input type="checkbox" checked={hideUnset} onChange={e => setHideUnset(e.target.checked)} /> Hide unset</label>
                      )}
                    </div>
                    <ValuesTable leaves={node.leaves} hideUnset={hideUnset} />
                  </section>
                )}

                {node.kind !== 'list' && node.children.length > 0 && (
                  <section className="nso-node-section">
                    <h4 className="nso-pane-title">Contents</h4>
                    <ContentsList sourceId={sourceId} items={node.children} hideUnset={hideUnset} onNavigate={onNavigate} />
                  </section>
                )}
              </>
            )}
      </div>
    </div>
  )
}

function ValuesTable({ leaves: all, hideUnset }: { leaves: BrowseLeaf[]; hideUnset: boolean }) {
  const leaves = all.filter(l => !hideUnset || l.value !== null)
  if (leaves.length === 0) return <p className="form-hint">{all.length ? 'Every value here is unset.' : 'No values at this level.'}</p>
  return (
    <div className="nso-table-wrap">
      <table className="nso-table nso-table--props">
        <tbody>
          {leaves.map(l => (
            <tr key={l.qname}>
              <th scope="row" title={l.description || l.qname}>
                {l.name}{l.isKey && <span className="nso-tag">key</span>}{!l.config && <span className="nso-tag">oper</span>}
              </th>
              <td className={l.value === null ? 'is-unset' : l.isDefault ? 'is-default' : undefined}>
                {l.value === null ? '—' : l.value}
                {l.units && l.value !== null && <span className="nso-node-units"> {l.units}</span>}
                {l.isDefault && <span className="nso-tag nso-tag--muted">default</span>}
              </td>
              <td className="nso-node-type">{l.kind === 'leaf-list' ? 'leaf-list' : l.typeName && !/^t\d+$/.test(l.typeName) && l.typeName !== 'string' ? l.typeName : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** A list's entries as a table: keys and a few leaves, paged, filterable; a row opens its entry. */
function ListEntries({ sourceId, keypath, schema, node, pageSize, onNavigate, compact }: {
  sourceId: string; keypath: string; schema: NsoSchemaResult; node: BrowseNode; pageSize: number
  onNavigate: (keypath: string) => void; compact?: boolean
}) {
  const columns = useMemo(() => listColumns(schema), [schema])
  const [rows, setRows] = useState<string[][] | null>(null)
  const [total, setTotal] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [filter, setFilter] = useState('')

  useEffect(() => {
    if (columns.length === 0) { setRows([]); return }
    let cancelled = false
    setRows(null); setError(null)
    queryNsoList(sourceId, keypath, columns, 1, pageSize)
      .then(r => { if (!cancelled) { setRows(r.rows); setTotal(r.total) } })
      .catch(err => { if (!cancelled) { setRows([]); setError(getErrorMessage(err, 'Could not read the entries')) } })
    return () => { cancelled = true }
  }, [sourceId, keypath, columns, pageSize])

  const loadMore = async () => {
    if (!rows) return
    setLoadingMore(true)
    try {
      const r = await queryNsoList(sourceId, keypath, columns, rows.length + 1, PAGE)
      setRows([...rows, ...r.rows])
      if (r.total !== null) setTotal(r.total)
    } catch (err) {
      setError(getErrorMessage(err, 'Could not read more entries'))
    } finally {
      setLoadingMore(false)
    }
  }

  const keyCount = node.keys?.length ?? 1
  const q = filter.trim().toLowerCase()
  const shown = (rows ?? []).filter(r => !q || r.some(v => v.toLowerCase().includes(q)))
  const more = total !== null && rows !== null && rows.length < total

  return (
    <>
      <div className="nso-node-section-head">
        <h4 className="nso-pane-title">{total !== null ? `${total.toLocaleString()} ${total === 1 ? 'entry' : 'entries'}` : 'Entries'}</h4>
        {(!compact || (total ?? 0) > 8) && (
          <input className="ns-input nso-node-filter" type="search" aria-label="Filter entries" placeholder="Filter loaded entries" value={filter} onChange={e => setFilter(e.target.value)} />
        )}
      </div>
      {error && <div className="nso-error" role="alert">{error}</div>}
      {rows === null ? <p className="form-hint">Reading the entries…</p>
        : rows.length === 0 ? <p className="form-hint">This list has no entries.</p>
          : (
            <div className={`nso-table-wrap${compact ? ' nso-table-wrap--compact' : ''}`}>
              <table className="nso-table nso-table--rows">
                <thead><tr>{columns.map((c, i) => <th key={c} className={i < keyCount ? 'is-key' : undefined}>{c}</th>)}</tr></thead>
                <tbody>
                  {shown.map(r => {
                    const target = keypathWithKeys(keypath, r.slice(0, keyCount))
                    return (
                      <tr key={target} tabIndex={0} className="is-link" title={`Open ${target}`} onClick={() => onNavigate(target)}
                        onKeyDown={e => { if (e.key === 'Enter') onNavigate(target) }}>
                        {r.map((v, i) => <td key={i} className={i < keyCount ? 'is-key' : undefined} title={v}>{v}</td>)}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {q && shown.length === 0 && <p className="form-hint">No loaded entry matches “{filter.trim()}”.</p>}
              {more && (compact
                ? <button className="ns-btn ns-btn--small ns-btn--ghost nso-node-more" onClick={() => onNavigate(keypath)}>Open the full list ({total!.toLocaleString()} entries)</button>
                : (
                  <button className="ns-btn ns-btn--small ns-btn--ghost nso-node-more" onClick={() => void loadMore()} disabled={loadingMore}>
                    {loadingMore ? 'Loading…' : `Load ${Math.min(PAGE, total! - rows.length)} more (${rows.length.toLocaleString()} of ${total!.toLocaleString()} shown)`}
                  </button>
                ))}
            </div>
          )}
    </>
  )
}

/** Child containers and lists as full-width rows that expand in place; Open drills in. */
function ContentsList({ sourceId, items, hideUnset, onNavigate }: {
  sourceId: string; items: BrowseChild[]; hideUnset: boolean; onNavigate: (keypath: string) => void
}) {
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (kp: string) => setOpen(prev => {
    const next = new Set(prev)
    if (next.has(kp)) next.delete(kp)
    else next.add(kp)
    return next
  })
  return (
    <ul className="nso-node-children">
      {items.map(c => {
        const isOpen = open.has(c.keypath)
        return (
          <li key={c.keypath} className={`nso-node-child${isOpen ? ' is-open' : ''}${c.exists === false ? ' is-absent' : ''}`}>
            <div className="nso-node-child-row">
              <button className="nso-node-child-toggle" aria-expanded={isOpen} aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${c.name}`} onClick={() => toggle(c.keypath)} title={c.keypath}>
                <span className="nso-node-child-icon" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                <span className="nso-node-child-name">{c.name}</span>
                <span className="nso-tree-kind">{c.kind}</span>
                {!c.config && <span className="nso-tag">oper</span>}
                {c.description && <span className="nso-node-child-desc">{c.description}</span>}
              </button>
              <button className="ns-btn ns-btn--small ns-btn--ghost nso-node-child-open" aria-label={`Open ${c.name}${c.kind === 'list' ? ' (list)' : ''}`} title={`Open ${c.keypath} on its own`} onClick={() => onNavigate(c.keypath)}>Open ›</button>
            </div>
            {isOpen && (
              <div className="nso-node-child-body">
                <InlineNode sourceId={sourceId} keypath={c.keypath} hideUnset={hideUnset} onNavigate={onNavigate} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** A child node shown inside its parent: values, entries, and its own expandable contents. */
function InlineNode({ sourceId, keypath, hideUnset, onNavigate }: {
  sourceId: string; keypath: string; hideUnset: boolean; onNavigate: (keypath: string) => void
}) {
  const { schema, node, error } = useNode(sourceId, keypath)
  if (error) return <div className="nso-error" role="alert">{error}</div>
  if (!node || !schema) return <p className="form-hint">Loading…</p>
  if (node.kind === 'list') {
    return <ListEntries sourceId={sourceId} keypath={keypath} schema={schema} node={node} pageSize={INLINE_PAGE} onNavigate={onNavigate} compact />
  }
  const empty = node.leaves.length === 0 && node.children.length === 0
  return (
    <>
      {node.leaves.length > 0 && <ValuesTable leaves={node.leaves} hideUnset={hideUnset} />}
      {node.children.length > 0 && <ContentsList sourceId={sourceId} items={node.children} hideUnset={hideUnset} onNavigate={onNavigate} />}
      {empty && <p className="form-hint">Nothing below this node.</p>}
      {node.actions.length > 0 && <p className="form-hint">Actions: {node.actions.map(a => a.name).join(', ')}. Open the node to run them.</p>}
    </>
  )
}

const LANG: Record<Exclude<View, 'data'>, NsoCodeLanguage> = { set: 'netcli', cli: 'netcli', xml: 'xml', json: 'json' }

function safeXml(text: string): string {
  try { return formatXml(text) } catch { return text }
}
