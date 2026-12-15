/**
 * Turn NSO's `get_schema` (with `insert_values`) into what a data browser
 * shows for one node: its leaves and their values, the containers and lists
 * below it, and its actions. This is the view NSO's own web UI config editor
 * gives: everything comes from the server's model, nothing is hardcoded.
 */
import { infoText, keypathWithKeys, parseKeypath, schemaRoot, splitInstanceKeypath, type NsoSchemaNode, type NsoSchemaResult } from './nsoSchema'

export interface BrowseLeaf {
  name: string
  qname: string
  kind: 'leaf' | 'leaf-list'
  /** The value to show (the default when nothing is set), or null when unset. */
  value: string | null
  /** True when `value` is the YANG default rather than a set value. */
  isDefault: boolean
  isKey: boolean
  /** False for operational (config false) data. */
  config: boolean
  typeName?: string
  units?: string
  description: string
}

export interface BrowseChild {
  name: string
  kind: 'container' | 'list'
  keypath: string
  config: boolean
  /** Presence containers that do not exist, as NSO reports. */
  exists?: boolean
  description: string
}

export interface BrowseAction { name: string; description: string }

export interface BrowseNode {
  kind: 'container' | 'list' | 'entry'
  name: string
  description: string
  /** List keys (lists and entries). */
  keys?: string[]
  leaves: BrowseLeaf[]
  children: BrowseChild[]
  actions: BrowseAction[]
}

function show(v: unknown): string | null {
  if (v === undefined || v === null) return null
  if (Array.isArray(v)) {
    const parts = v.filter(x => x !== null && x !== undefined).map(x => (typeof x === 'object' ? JSON.stringify(x) : String(x)))
    return parts.length ? parts.join(', ') : null
  }
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

/** Children of a node with choices and cases flattened: the active case's nodes, or every case's when NSO does not say. */
function flatChildren(nodes: NsoSchemaNode[] | undefined): NsoSchemaNode[] {
  const out: NsoSchemaNode[] = []
  for (const n of nodes ?? []) {
    if (n.kind === 'choice') {
      const cases = (n.cases ?? n.children ?? []) as NsoSchemaNode[]
      const active = typeof n.active === 'string' ? cases.filter(c => c.name === n.active) : cases
      for (const c of active) out.push(...flatChildren(c.kind === 'case' ? c.children : [c]))
    } else if (n.kind === 'case') {
      out.push(...flatChildren(n.children))
    } else out.push(n)
  }
  return out
}

export function browseNode(schema: NsoSchemaResult, keypath: string): BrowseNode {
  const root = schemaRoot(schema)
  const keys = Array.isArray(root?.key) ? root.key : undefined
  const isEntry = root?.kind === 'list' && splitInstanceKeypath(keypath).keys !== null
  const base = keypath.replace(/\/+$/, '')
  const node: BrowseNode = {
    kind: root?.kind === 'list' ? (isEntry ? 'entry' : 'list') : 'container',
    name: root?.name ?? base.split('/').pop() ?? '',
    description: infoText(root?.info),
    keys,
    leaves: [],
    children: [],
    actions: [],
  }
  for (const c of flatChildren(root?.children)) {
    if (!c.name || c.hidden === true) continue
    if (c.kind === 'leaf' || c.kind === 'leaf-list' || c.kind === 'key') {
      const set = show(c.value)
      node.leaves.push({
        name: c.name,
        qname: c.qname ?? c.name,
        kind: c.kind === 'leaf-list' ? 'leaf-list' : 'leaf',
        value: set ?? c.default ?? null,
        isDefault: set === null && c.default !== undefined,
        isKey: c.kind === 'key' || !!keys?.includes(c.name),
        config: c.config !== false,
        typeName: c.type?.name,
        units: c.units,
        description: infoText(c.info),
      })
    } else if (c.kind === 'container' || c.kind === 'list') {
      node.children.push({
        name: c.name,
        kind: c.kind,
        keypath: `${base}/${c.qname ?? c.name}`,
        config: c.config !== false,
        ...(typeof c.exists === 'boolean' ? { exists: c.exists } : {}),
        description: infoText(c.info),
      })
    } else if (c.kind === 'action') {
      node.actions.push({ name: c.name, description: infoText(c.info) })
    }
  }
  return node
}

/** Columns for a list's table: its keys, then up to four plain leaves from the list's own module. */
export function listColumns(schema: NsoSchemaResult, max = 4): string[] {
  const root = schemaRoot(schema)
  const keys = Array.isArray(root?.key) ? [...root.key] : []
  const prefix = (root?.qname ?? '').split(':')[0]
  const extra = flatChildren(root?.children)
    .filter(c => c.kind === 'leaf' && c.name && c.hidden !== true && !keys.includes(c.name) && (c.qname ?? '').split(':')[0] === prefix)
    .slice(0, max)
    .map(c => c.name as string)
  return [...keys, ...extra]
}

export interface DataRoot { name: string; module: string; keypath: string }

/** Top-level data nodes from RESTCONF `GET /data?depth=1`, as keypaths (modules NSO has no prefix for are left out). */
export function dataRoots(body: unknown, moduleToPrefix: Record<string, string>): DataRoot[] {
  const obj = (body ?? {}) as Record<string, unknown>
  const data = (obj['ietf-restconf:data'] ?? obj.data ?? obj) as Record<string, unknown>
  const out: DataRoot[] = []
  for (const k of Object.keys(data ?? {})) {
    const i = k.indexOf(':')
    if (i <= 0) continue
    const module = k.slice(0, i)
    const name = k.slice(i + 1)
    const prefix = moduleToPrefix[module]
    if (!prefix) continue
    out.push({ name, module, keypath: `/${prefix}:${name}` })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.module.localeCompare(b.module))
}

export interface Crumb { label: string; keypath: string }

/** One crumb per container, list, and list entry of a keypath. */
export function keypathCrumbs(keypath: string): Crumb[] {
  const crumbs: Crumb[] = []
  let path = ''
  for (const seg of parseKeypath(keypath)) {
    path += `/${seg.prefix ? `${seg.prefix}:` : ''}${seg.name}`
    crumbs.push({ label: seg.name, keypath: path })
    if (seg.keys) {
      path = keypathWithKeys(path, seg.keys)
      crumbs.push({ label: seg.keys.join(' '), keypath: path })
    }
  }
  return crumbs
}
