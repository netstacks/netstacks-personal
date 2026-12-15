// What one NSO device offers, read from the schema NSO mounts for its NED:
// live-status exec commands and state, NED RPCs and device actions. Nothing
// here knows any NED, command or RPC by name; everything comes from the model.
//
// Also: how NetStacks sessions and NSO devices are matched to each other.

import { buildFormModel, infoText, schemaRoot, type NsoSchemaNode, type NsoSchemaResult } from './nsoSchema'
import type { NsoDevice } from '../api/nso'

export type NsoActionGroup = 'device' | 'live' | 'rpc'

export interface NsoActionRef {
  group: NsoActionGroup
  /** Full keypath of the action node (qualified names), usable with keypathToRestconf. */
  keypath: string
  /** Local name ('any'). */
  name: string
  /** Path below the group root without prefixes ('exec/any'); for RPCs the action name. */
  label: string
  description: string
  /** False when NSO's access rules (NACM) do not let this user run it. */
  allowed: boolean
  /** The free-text input used as a command line; null → full form. */
  commandField: string | null
  commandIsList: boolean
  /** False when the action's input/output were not part of the schema read (lazy RPC lists). */
  schemaLoaded: boolean
}

export interface NsoStateNode {
  keypath: string
  label: string
  kind: 'list' | 'container'
}

export interface NsoDeviceCapabilities {
  deviceActions: NsoActionRef[]
  /** live-status actions with a command line (shown in the Live console). */
  execActions: NsoActionRef[]
  /** Other live-status actions (shown under Actions & RPCs). */
  liveActions: NsoActionRef[]
  rpcs: NsoActionRef[]
  /** Top-level live-status containers and lists that hold data. */
  stateNodes: NsoStateNode[]
}

function qualified(node: NsoSchemaNode): string {
  return node.qname ?? node.name ?? ''
}

function isAction(node: NsoSchemaNode): boolean {
  return node.kind === 'action' && !!node.name && node.hidden !== true
}

function allowed(node: NsoSchemaNode): boolean {
  const access = node.access as { execute?: unknown } | undefined
  return access?.execute !== false
}

/** True when the subtree holds anything other than actions. */
function holdsData(node: NsoSchemaNode): boolean {
  return (node.children ?? []).some(c => !isAction(c) && (c.kind === 'leaf' || c.kind === 'leaf-list' || c.kind === 'key' || holdsData(c) || ((c.kind === 'list' || c.kind === 'container') && !c.children)))
}

/**
 * The input that serves as a command line: the only free-text input (a
 * leaf-list, or a leaf typed as text) when every other input is optional or a
 * list/container. Null when the action needs a full form.
 */
export function commandFieldOf(action: NsoSchemaNode, meta?: NsoSchemaResult['meta']): { field: string; isList: boolean } | null {
  if (!Array.isArray(action.children)) return null
  const form = buildFormModel({ meta, data: action })
  const inputs = form?.children ?? []
  const text = inputs.filter(f => f.kind === 'leaf-list' || (f.kind === 'leaf' && f.input === 'text'))
  if (text.length !== 1) return null
  const [cmd] = text
  const othersOptional = inputs.every(f => f === cmd || !f.mandatory || f.kind === 'list' || f.kind === 'container')
  return othersOptional ? { field: cmd.name, isList: cmd.kind === 'leaf-list' } : null
}

function actionRef(
  group: NsoActionGroup, node: NsoSchemaNode, keypath: string, label: string, meta?: NsoSchemaResult['meta'],
): NsoActionRef {
  const cmd = group === 'live' ? commandFieldOf(node, meta) : null
  return {
    group,
    keypath,
    name: node.name as string,
    label,
    description: infoText(node.info),
    allowed: allowed(node),
    commandField: cmd?.field ?? null,
    commandIsList: cmd?.isList ?? false,
    schemaLoaded: Array.isArray(node.children),
  }
}

/** Every action below `root`, with keypaths built from qualified names. */
function collectActions(
  group: NsoActionGroup, root: NsoSchemaNode, rootKeypath: string, meta: NsoSchemaResult['meta'] | undefined,
  label: (trail: string[]) => string,
): NsoActionRef[] {
  const out: NsoActionRef[] = []
  const walk = (node: NsoSchemaNode, keypath: string, trail: string[]) => {
    for (const c of node.children ?? []) {
      if (!c.name) continue
      const kp = `${keypath}/${qualified(c)}`
      if (isAction(c)) out.push(actionRef(group, c, kp, label([...trail, c.name]), meta))
      else if (c.kind === 'container') walk(c, kp, [...trail, c.name])
    }
  }
  walk(root, rootKeypath, [])
  return out
}

export function discoverDeviceCapabilities(deviceKeypath: string, parts: {
  device?: NsoSchemaResult | null
  liveStatus?: NsoSchemaResult | null
  rpc?: NsoSchemaResult | null
}): NsoDeviceCapabilities {
  const caps: NsoDeviceCapabilities = { deviceActions: [], execActions: [], liveActions: [], rpcs: [], stateNodes: [] }

  const device = parts.device ? schemaRoot(parts.device) : null
  if (device) {
    for (const c of device.children ?? []) {
      if (isAction(c)) caps.deviceActions.push(actionRef('device', c, `${deviceKeypath}/${qualified(c)}`, c.name as string, parts.device?.meta))
    }
  }

  const live = parts.liveStatus ? schemaRoot(parts.liveStatus) : null
  if (live) {
    const root = parts.liveStatus?.meta?.keypath ?? `${deviceKeypath}/ncs:live-status`
    for (const a of collectActions('live', live, root, parts.liveStatus?.meta, t => t.join('/'))) {
      if (a.commandField) caps.execActions.push(a)
      else caps.liveActions.push(a)
    }
    for (const c of live.children ?? []) {
      if ((c.kind === 'container' || c.kind === 'list') && c.name && holdsData(c)) {
        caps.stateNodes.push({ keypath: `${root}/${qualified(c)}`, label: c.name, kind: c.kind })
      }
    }
  }

  const rpc = parts.rpc ? schemaRoot(parts.rpc) : null
  if (rpc) {
    const root = parts.rpc?.meta?.keypath ?? `${deviceKeypath}/ncs:rpc`
    caps.rpcs = collectActions('rpc', rpc, root, parts.rpc?.meta, t => t[t.length - 1])
  }
  return caps
}

// === Output ===

export type NsoOutput =
  | { kind: 'empty' }
  | { kind: 'text'; text: string; prompt: string | null }
  | { kind: 'tree'; value: unknown }

function isEmpty(v: unknown): boolean {
  return v === null || v === undefined || v === ''
    || (typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0)
    || (Array.isArray(v) && v.length === 0)
}

/** How to show an action's output: terminal text, a structured tree, or nothing. */
export function classifyNsoOutput(data: unknown): NsoOutput {
  let v = data
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const keys = Object.keys(v as object)
    if (keys.length === 1 && /(^|:)output$/.test(keys[0])) v = (v as Record<string, unknown>)[keys[0]]
  }
  if (isEmpty(v)) return { kind: 'empty' }
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const values = Object.values(v as object)
    if (values.length === 1 && typeof values[0] === 'string') {
      const lines = values[0].replace(/\r\n?/g, '\n').split('\n')
      while (lines.length > 0 && lines[0].trim() === '') lines.shift()
      while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop()
      let prompt: string | null = null
      const last = lines[lines.length - 1]?.trim()
      if (last && /[#>]$/.test(last) && !/\s/.test(last) && !last.startsWith('<')) {
        prompt = last
        lines.pop()
      }
      const text = lines.join('\n').trimEnd()
      if (text === '' && prompt === null) return { kind: 'empty' }
      return { kind: 'text', text, prompt }
    }
  }
  if (typeof v === 'string') return classifyNsoOutput({ result: v })
  return { kind: 'tree', value: v }
}

/** The RFC 7951 input for running an exec-style action with a command line. */
export function execInput(action: NsoActionRef, command: string, options?: Record<string, unknown>): Record<string, unknown> {
  const input: Record<string, unknown> = { ...(options ?? {}) }
  if (action.commandField) input[action.commandField] = action.commandIsList ? [command] : command
  return input
}

// === Matching ===

export interface NsoMatch<T> {
  /** The single best candidate; null when there is none or several tie. */
  best: T | null
  candidates: T[]
}

const lc = (s: string | undefined | null) => (s ?? '').trim().toLowerCase()
const shortName = (s: string) => s.split('.')[0]

/**
 * Tiers: exact name, then address/host, then short name. The first non-empty
 * tier wins. Only the first two can pick a `best` on their own: a short-name
 * hit (pe1.siteA vs pe1.siteB) is offered as a candidate for the user to confirm.
 */
const CONFIDENT_TIERS = 2
function tiered<T>(items: T[], tiers: ((t: T) => boolean)[]): NsoMatch<T> {
  for (let i = 0; i < tiers.length; i++) {
    const hits = items.filter(tiers[i])
    if (hits.length > 0) return { best: hits.length === 1 && i < CONFIDENT_TIERS ? hits[0] : null, candidates: hits }
  }
  return { best: null, candidates: [] }
}

export function matchDevicesForSession(devices: NsoDevice[], s: { name: string; host: string }): NsoMatch<NsoDevice> {
  const name = lc(s.name)
  const host = lc(s.host)
  return tiered(devices, [
    d => !!name && lc(d.name) === name,
    d => !!host && (lc(d.address) === host || lc(d.name) === host),
    d => !!name && shortName(lc(d.name)) === shortName(name),
  ])
}

export function matchSessionsForDevice<S extends { id: string; name: string; host: string }>(sessions: S[], d: NsoDevice): NsoMatch<S> {
  const name = lc(d.name)
  const address = lc(d.address)
  return tiered(sessions, [
    s => !!name && lc(s.name) === name,
    s => !!address && (lc(s.host) === address || lc(s.host) === name),
    s => !!name && shortName(lc(s.name)) === shortName(name),
  ])
}
