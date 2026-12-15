import { useRef, useEffect, useMemo, useState } from 'react'
import { getNsoModuleRoots, getNsoNode, listNsoDataRoots, listNsoYangModules, queryNsoList, type NsoYangModule } from '../../../api/nso'
import { keypathWithKeys, schemaRoot, type NsoSchemaNode, type NsoSchemaResult } from '../../../lib/nsoSchema'
import { browseNode, type DataRoot } from '../../../lib/nsoBrowse'
import { getErrorMessage } from '../../../api/errors'
import NsoNodeView from './NsoNodeView'
import NsoSplit from '../NsoSplit'
import { readNsoView, writeNsoView } from '../nsoViewCache'

interface TreeNode {
  /** Keypath for data nodes; `ns:<namespace>` for module roots. */
  id: string
  label: string
  kind: 'module' | 'container' | 'list' | 'entry'
  namespace?: string
  keypath?: string
  description?: string
  /** Secondary text (the module of a data root). */
  hint?: string
}

type TreeMode = 'data' | 'modules'
const TREE_KEY = 'nso.explorer.tree'
const ENTRY_LIMIT = 100

function childNodes(schema: NsoSchemaResult, parentKeypath: string): TreeNode[] {
  const root = schemaRoot(schema)
  return (root?.children ?? [])
    .filter((c: NsoSchemaNode) => (c.kind === 'container' || c.kind === 'list') && !!c.name && c.hidden !== true)
    .map(c => {
      const keypath = `${parentKeypath}/${c.qname ?? c.name}`
      return { id: keypath, label: c.name as string, kind: c.kind as 'container' | 'list', keypath }
    })
}

/**
 * Browse NSO the way its web UI config editor does: start at the data NSO
 * holds, open any container, list or list entry to see its values, entries
 * and actions, and edit it with the generated form. The YANG module view is
 * kept for browsing the model itself.
 */
export default function NsoExplorerSection({ sourceId, refreshSeq, sourceName }: { sourceId: string; refreshSeq: number; sourceName?: string }) {
  const [mode, setMode] = useState<TreeMode>(() => (localStorage.getItem(TREE_KEY) === 'modules' ? 'modules' : 'data'))
  const [roots, setRoots] = useState<DataRoot[] | null>(null)
  const [rootsError, setRootsError] = useState<string | null>(null)
  const [modules, setModules] = useState<NsoYangModule[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [children, setChildren] = useState<Map<string, TreeNode[] | 'loading' | { error: string }>>(new Map())
  const [pathInput, setPathInput] = useState('')
  const mounted = useRef(false)
  const [open, setOpen] = useState<{ path: string; seq: number } | null>(null)

  useEffect(() => { localStorage.setItem(TREE_KEY, mode) }, [mode])

  // Data roots
  useEffect(() => {
    let cancelled = false
    const cached = readNsoView<DataRoot[]>(sourceId, 'dataRoots')
    if (cached && refreshSeq === 0) { setRoots(cached); return }
    setRoots(null)
    setRootsError(null)
    listNsoDataRoots(sourceId)
      .then(list => { if (!cancelled) { setRoots(list); writeNsoView(sourceId, 'dataRoots', list) } })
      .catch(err => { if (!cancelled) { setRoots([]); setRootsError(getErrorMessage(err, 'Could not read the data NSO holds')) } })
    return () => { cancelled = true }
  }, [sourceId, refreshSeq])

  // YANG modules (only when that view is used)
  useEffect(() => {
    if (mode !== 'modules') return
    let cancelled = false
    const first = !mounted.current
    mounted.current = true
    const cached = readNsoView<NsoYangModule[]>(sourceId, 'modules')
    if (first && cached) { setModules(cached); return }
    setModules(null)
    setError(null)
    listNsoYangModules(sourceId)
      .then(list => { if (!cancelled) { setModules(list); writeNsoView(sourceId, 'modules', list) } })
      .catch(err => { if (!cancelled) { setModules([]); setError(getErrorMessage(err, 'Could not read the module list from NSO')) } })
    return () => { cancelled = true }
  }, [sourceId, refreshSeq, mode])

  useEffect(() => { setExpanded(new Set()); setChildren(new Map()) }, [sourceId, refreshSeq])

  const q = filter.trim().toLowerCase()
  const topNodes: TreeNode[] = useMemo(() => {
    if (mode === 'data') {
      return (roots ?? [])
        .filter(r => !q || r.name.toLowerCase().includes(q) || r.module.toLowerCase().includes(q))
        .map(r => ({ id: r.keypath, label: r.name, kind: 'container' as const, keypath: r.keypath, hint: r.module, description: `${r.keypath} (${r.module})` }))
    }
    return (modules ?? [])
      .filter(m => !q || m.name.toLowerCase().includes(q))
      .map(m => ({ id: `ns:${m.namespace}`, label: m.name, kind: 'module' as const, namespace: m.namespace, description: m.namespace }))
  }, [mode, roots, modules, q])

  const load = async (node: TreeNode) => {
    setChildren(prev => new Map(prev).set(node.id, 'loading'))
    try {
      let list: TreeNode[]
      if (node.kind === 'module') list = childNodes(await getNsoModuleRoots(sourceId, node.namespace as string), '')
      else if (node.kind === 'list') {
        const keys = browseNode(await getNsoNode(sourceId, node.keypath as string), node.keypath as string).keys ?? []
        const { rows } = await queryNsoList(sourceId, node.keypath as string, keys.length ? keys : ['name'], 1, ENTRY_LIMIT)
        list = rows.map(r => {
          const kp = keypathWithKeys(node.keypath as string, r)
          return { id: kp, label: r.join(' '), kind: 'entry' as const, keypath: kp }
        })
      } else {
        const b = browseNode(await getNsoNode(sourceId, node.keypath as string), node.keypath as string)
        list = b.children.map(c => ({ id: c.keypath, label: c.name, kind: c.kind, keypath: c.keypath, description: c.description || c.keypath }))
      }
      setChildren(prev => new Map(prev).set(node.id, list))
    } catch (err) {
      setChildren(prev => new Map(prev).set(node.id, { error: getErrorMessage(err, 'Could not read this part of NSO') }))
    }
  }

  const toggle = (node: TreeNode) => {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(node.id)) next.delete(node.id)
      else {
        next.add(node.id)
        if (!children.has(node.id)) void load(node)
      }
      return next
    })
  }

  const openPath = (path: string) => { setPathInput(path); setOpen({ path, seq: Date.now() }) }

  const renderNodes = (nodes: TreeNode[], depth: number): React.ReactNode => nodes.map(node => {
    const isOpen = expanded.has(node.id)
    const kids = children.get(node.id)
    return (
      <li key={node.id}>
        <div className={`nso-tree-row${node.keypath && open?.path === node.keypath ? ' is-active' : ''}`} style={{ paddingLeft: 6 + depth * 14 }}>
          <button className="nso-tree-twisty" aria-label={isOpen ? `Collapse ${node.label}` : `Expand ${node.label}`} aria-expanded={isOpen} onClick={() => toggle(node)}>
            {isOpen ? '▾' : '▸'}
          </button>
          {node.keypath ? (
            <button className="nso-tree-label" title={node.description ?? node.keypath} onClick={() => openPath(node.keypath as string)}>
              {node.label}{node.hint ? <span className="nso-tree-kind">{node.hint}</span> : node.kind !== 'container' && <span className="nso-tree-kind">{node.kind}</span>}
            </button>
          ) : (
            <button className="nso-tree-label nso-tree-label--module" title={node.description} onClick={() => toggle(node)}>{node.label}</button>
          )}
        </div>
        {isOpen && (
          kids === 'loading' ? <p className="form-hint nso-tree-note" style={{ paddingLeft: 26 + depth * 14 }}>Loading…</p>
            : kids && 'error' in kids ? <p className="nso-error nso-tree-note" style={{ marginLeft: 26 + depth * 14 }}>{kids.error}</p>
              : kids && kids.length === 0 ? <p className="form-hint nso-tree-note" style={{ paddingLeft: 26 + depth * 14 }}>{node.kind === 'list' ? 'No entries.' : node.keypath ? 'No containers or lists inside.' : 'Nothing to open: this module only adds to other models or defines types.'}</p>
                : kids ? (
                  <ul className="nso-tree">
                    {renderNodes(kids, depth + 1)}
                    {node.kind === 'list' && kids.length >= ENTRY_LIMIT && <li className="form-hint nso-tree-note" style={{ paddingLeft: 26 + depth * 14 }}>First {ENTRY_LIMIT} shown. Open the list to page through all entries.</li>}
                  </ul>
                ) : null
        )}
      </li>
    )
  })

  const loading = mode === 'data' ? roots === null : modules === null
  const listError = mode === 'data' ? rootsError : error

  return (
    <NsoSplit id="explorer" minWidth={220} minSecond={360}>
      <div className="nso-pane nso-pane--list nso-pane--fixed">
        <form className="nso-toolbar" onSubmit={e => { e.preventDefault(); if (pathInput.trim()) openPath(pathInput.trim()) }}>
          <input className="ns-input" aria-label="Model path" placeholder="Go to a keypath, e.g. /ncs:devices/device{name}" title="Any node in NSO, written as a keypath with YANG prefixes" value={pathInput} onChange={e => setPathInput(e.target.value)} spellCheck={false} />
          <button type="submit" className="ns-btn ns-btn--small" disabled={!pathInput.trim()}>Go</button>
        </form>
        <div className="nso-toolbar">
          <div className="nso-segmented" role="radiogroup" aria-label="Browse">
            <button role="radio" aria-checked={mode === 'data'} className={`nso-segmented-item${mode === 'data' ? ' is-active' : ''}`} onClick={() => setMode('data')} title="The data NSO holds">Data</button>
            <button role="radio" aria-checked={mode === 'modules'} className={`nso-segmented-item${mode === 'modules' ? ' is-active' : ''}`} onClick={() => setMode('modules')} title="Every YANG module NSO has loaded">YANG modules</button>
          </div>
          <input className="ns-input" type="search" aria-label={mode === 'data' ? 'Filter top-level nodes' : 'Filter modules'} placeholder="Filter" value={filter} onChange={e => setFilter(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
        </div>
        {listError && <div className="nso-error" role="alert">{listError}</div>}
        {loading ? <p className="form-hint">{mode === 'data' ? 'Reading what NSO holds…' : 'Reading NSO\'s modules…'}</p> : (
          <div className="nso-pane-scroll">
            <ul className="nso-tree">{renderNodes(topNodes, 0)}</ul>
            {topNodes.length === 0 && q && <p className="form-hint">Nothing matches “{filter.trim()}”.</p>}
          </div>
        )}
      </div>
      <div className="nso-pane nso-pane--detail nso-pane--fixed">
        {open
          ? <NsoNodeView key={`${open.path}\n${open.seq}\n${refreshSeq}`} sourceId={sourceId} sourceName={sourceName} keypath={open.path} onNavigate={openPath} />
          : (
            <div className="nso-empty-detail">
              <p className="nso-empty-detail-title">Explore NSO</p>
              <p className="form-hint">Open any node on the left, or type a keypath, to see its values, list entries and actions, view its configuration as Set, CLI, XML or JSON, and edit it. This is the same data NSO's web UI config editor shows.</p>
            </div>
          )}
      </div>
    </NsoSplit>
  )
}
