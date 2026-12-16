// Device CLI → NSO CLI for MOP "config" steps (sent with `load merge terminal`).
//
// CLI NEDs take the device's own syntax under `devices device X config`.
// NETCONF NEDs (e.g. Junos) need NSO's model path instead; each `set`/`delete`
// line is walked through the device's model as NSO reports it, so nothing
// here knows any vendor's tree.

import { getNsoModel } from '../api/nso'
import { schemaRoot } from './nsoSchema'
import { cliWords } from './nsoModifications'

export interface NsoLookupNode {
  kind?: string
  name?: string
  qname?: string
  key?: string[] | boolean
  children?: NsoLookupNode[]
  cases?: NsoLookupNode[]
}

/** The model node at a schema keypath (children one level deep), or null. */
export type NsoSchemaLookup = (keypath: string) => Promise<NsoLookupNode | null>

/** `get_schema` (levels 1) against an NSO server, cached per keypath. */
export function nsoSchemaLookup(sourceId: string): NsoSchemaLookup {
  const cache = new Map<string, Promise<NsoLookupNode | null>>()
  return keypath => {
    let hit = cache.get(keypath)
    if (!hit) {
      hit = getNsoModel(sourceId, keypath, { levels: 1 })
        .then(m => schemaRoot(m.schema) as NsoLookupNode | null)
        .catch(() => null)
      cache.set(keypath, hit)
    }
    return hit
  }
}

const quoteName = (n: string) => (/[\s"]/.test(n) ? `"${n.replace(/"/g, '\\"')}"` : n)

/** Children with choices/cases flattened (CLI paths never name a choice). */
function childrenOf(node: NsoLookupNode): NsoLookupNode[] {
  const out: NsoLookupNode[] = []
  const walk = (list: NsoLookupNode[] | undefined) => {
    for (const c of list ?? []) {
      if (c.kind === 'choice' || c.kind === 'case') {
        walk(c.children)
        walk(c.cases)
      } else out.push(c)
    }
  }
  walk(node.children)
  walk(node.cases)
  return out
}

const keyCount = (n: NsoLookupNode) => (Array.isArray(n.key) && n.key.length > 0 ? n.key.length : 1)

/** Translate one set/delete path for a NETCONF device; null + error when a word has no place. */
async function translatePath(
  words: string[],
  root: string,
  lookup: NsoSchemaLookup,
): Promise<{ path: string[] } | { bad: string; hint?: string }> {
  const out: string[] = []
  let keypath = root
  let depth = 0
  let i = 0
  while (i < words.length) {
    const node = await lookup(keypath)
    if (!node) return { bad: words[i] }
    const kids = childrenOf(node)
    const word = words[i]
    let child = kids.find(c => c.name === word)
    let implicitKey = false
    if (!child) {
      const lists = kids.filter(c => c.kind === 'list')
      if (kids.length === 1 && kids[0].kind === 'container') {
        // A single wrapper container the CLI never shows (e.g. `configuration`).
        child = kids[0]
        out.push(child.name ?? '')
        keypath += `/${depth === 0 ? child.qname ?? child.name : child.name}`
        depth++
        continue
      }
      // A container whose list the CLI never names (`interfaces ae1` →
      // `interfaces interface ae1`, `routing-instances r1` → `… instance r1`):
      // its only list, else the longest list name inside the container's
      // name. Never inside a list entry: there an unknown word is unknown.
      const named = lists
        .filter(l => l.name && (node.name ?? '').includes(l.name))
        .sort((a, b) => (b.name?.length ?? 0) - (a.name?.length ?? 0))
      const hidden = node.kind === 'list' ? undefined : lists.length === 1 ? lists[0] : named[0]
      if (hidden) {
        child = hidden
        implicitKey = true
      } else if (node.kind !== 'list' && lists.length > 1) {
        return { bad: word, hint: lists.map(l => l.name).join(', ') }
      } else return { bad: word }
    }
    out.push(child.name ?? '')
    keypath += `/${depth === 0 ? child.qname ?? child.name : child.name}`
    depth++
    if (!implicitKey) i++
    if (child.kind === 'list') {
      const n = keyCount(child)
      const keys = words.slice(i, i + n)
      if (keys.length < n) return { bad: words[words.length - 1] }
      out.push(...keys)
      i += n
    } else if (child.kind === 'leaf') {
      if (i < words.length) out.push(words.slice(i).join(' '))
      return { path: out }
    } else if (child.kind === 'leaf-list') {
      if (i < words.length) out.push('[', ...words.slice(i), ']')
      return { path: out }
    }
  }
  return { path: out }
}

/** C-style NSO CLI for one device's commands. */
export async function toNsoCli(
  commands: string,
  device: { name: string; nedType: string | null },
  lookup: NsoSchemaLookup,
): Promise<{ text: string; errors: string[] }> {
  const lines = commands.split(/\r?\n/)
  const name = quoteName(device.name)
  if (device.nedType !== 'netconf') {
    const body = lines.filter(l => l.trim() !== '').map(l => `  ${l.replace(/\s+$/, '')}`)
    return { text: [`devices device ${name}`, ' config', ...body, ' !', '!'].join('\n'), errors: [] }
  }
  // Memoise within this call so shared prefixes are looked up once.
  const memo = new Map<string, Promise<NsoLookupNode | null>>()
  const cached: NsoSchemaLookup = kp => {
    let p = memo.get(kp)
    if (!p) memo.set(kp, (p = lookup(kp)))
    return p
  }
  const root = `/ncs:devices/device{${device.name}}/config`
  const out: string[] = []
  const errors: string[] = []
  for (let n = 0; n < lines.length; n++) {
    const words = cliWords(lines[n].trim())
    if (words.length === 0) continue
    const verb = words[0]
    if ((verb !== 'set' && verb !== 'delete') || words.length < 2) {
      errors.push(`line ${n + 1}: use set/delete commands for ${device.name}`)
      continue
    }
    const r = await translatePath(words.slice(1), root, cached)
    if ('bad' in r) {
      const hint = r.hint ? ` (expected one of: ${r.hint})` : ''
      errors.push(`line ${n + 1}: "${r.bad}" is not in ${device.name}'s model${hint}`)
      continue
    }
    out.push(`${verb === 'delete' ? 'no ' : ''}devices device ${name} config ${r.path.join(' ')}`)
  }
  return { text: out.join('\n'), errors }
}

/** One `load merge terminal` payload from several devices' NSO CLI. */
export function combineNsoCli(parts: { text: string }[]): string {
  return parts.map(p => p.text).filter(t => t.trim() !== '').join('\n')
}
