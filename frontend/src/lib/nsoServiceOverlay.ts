/**
 * Which lines of a device's Set view are owned by which NSO services.
 *
 * NSO reports ownership as FASTMAP metadata: RESTCONF `GET …/config?with-service-meta-data`
 * annotates nodes with backpointers (the service instances that created
 * them) and a refcount. The annotated JSON is turned into a map from node
 * path to owners, then every Set line looks up its own node — one pass,
 * proportional to the size of the configuration, whatever the number of
 * services.
 *
 * A line belongs to the services of its nearest annotated node: its own
 * leaf when NSO annotated it, else the list entry or container above it.
 * NSO sends a node's backpointers either as a JSON array or as one string in
 * its CLI form, `[ /svc:a{x} /svc:b{y} ]`.
 */
import { normalizeSetPath } from './nsoSetStyle'

export interface ServiceOverlay {
  /** Service instance-identifiers, as NSO reports them; owners are indexes into this. */
  services: string[]
  /** Per Set line: the indexes of the services that own it (empty when none). */
  lineOwners: number[][]
  /** Per service: how many lines it owns. */
  lineCounts: number[]
  /** Owned nodes no Set line falls under (should be none; shown to help diagnose). */
  unmatched: { count: number; examples: string[] }
}

const SEP = '\u0001'
const local = (k: string) => k.slice(k.indexOf(':') + 1)
const unquote = (t: string) => (t.length >= 2 && t[0] === '"' && t[t.length - 1] === '"' ? t.slice(1, -1).replace(/\\(.)/g, '$1') : t)
const scalar = (v: unknown) => (v === null ? '' : String(v))
const isScalar = (v: unknown) => v === null || typeof v !== 'object'

/** Split NSO's CLI-form list `[ a b{"x y"} ]` into its items (spaces inside braces or quotes kept). */
export function splitBackpointerList(text: string): string[] {
  const t = text.trim().replace(/^\[/, '').replace(/\]$/, '')
  const out: string[] = []
  let cur = ''
  let depth = 0
  let quoted = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (quoted) { cur += c; if (c === '\\') { cur += t[++i] ?? '' } else if (c === '"') quoted = false; continue }
    if (c === '"') { quoted = true; cur += c; continue }
    if (c === '{') depth++
    if (c === '}') depth = Math.max(0, depth - 1)
    if (/\s/.test(c) && depth === 0) { if (cur) out.push(cur); cur = ''; continue }
    cur += c
  }
  if (cur) out.push(cur)
  return out
}

function backpointers(annotation: unknown): string[] {
  if (!annotation || typeof annotation !== 'object') return []
  for (const [k, v] of Object.entries(annotation as Record<string, unknown>)) {
    if (k === 'backpointer' || k.endsWith(':backpointer')) {
      return (Array.isArray(v) ? v : [v])
        .filter((x): x is string => typeof x === 'string')
        .flatMap(x => (x.trim().startsWith('[') || /\s/.test(x.trim()) ? splitBackpointerList(x) : [x.trim()]))
        .filter(Boolean)
    }
  }
  return []
}

/**
 * @param paths the Set view's lines as path arrays (from nsoConfigToSetPaths)
 * @param meta  the annotated JSON for the device's config, or for one section of it
 * @param base  the path of the fetched section's parent, when `meta` is a section
 */
export function serviceOverlay(paths: string[][], meta: unknown, base: string[] = []): ServiceOverlay {
  const services: string[] = []
  const index = new Map<string, number>()
  const owned = new Map<string, number[]>()

  const ownersOf = (annotation: unknown): number[] => backpointers(annotation).map(id => {
    let n = index.get(id)
    if (n === undefined) { n = services.length; services.push(id); index.set(id, n) }
    return n
  })
  // Every Set line and each of its prefixes, to tell how the CLI spells a list entry.
  const lines = paths.map(raw => raw.map(unquote))
  const prefixes = new Set<string>()
  const full = new Set<string>()
  const next = new Map<string, Set<string>>() // a prefix → the tokens that follow it
  for (const p of lines) {
    for (let n = 1; n <= p.length; n++) {
      prefixes.add(p.slice(0, n).join(SEP))
      const at = p.slice(0, n - 1).join(SEP)
      let set = next.get(at)
      if (!set) next.set(at, (set = new Set()))
      set.add(p[n - 1])
    }
    full.add(p.join(SEP))
  }
  const norm = (path: string[]) => normalizeSetPath(path)?.join(SEP)
  /** A node's name as the CLI prints it there: its own, or the one CLI token extending it (`tacacs` → `tacacs+`). */
  const cliName = (path: string[], name: string): string => {
    const own = norm([...path, name])
    if (own === undefined || prefixes.has(own)) return name
    const at = normalizeSetPath(path)
    const after = at ? next.get(at.join(SEP)) : path.length === 0 ? next.get('') : undefined
    if (!after) return name
    const alts = [...after].filter(t => t.length > name.length && t.startsWith(name) && !/[\w-]/.test(t[name.length]))
    return alts.length === 1 ? alts[0] : name
  }
  /**
   * The path of a list entry as the CLI prints it. NSO sends key leaves first;
   * the CLI may print each key bare (`tacacs T1`) or after its name
   * (`cmdrules cmdrule 1`, `server-private 192.0.2.5 port 49`). Leading leaves
   * are taken as keys while the CLI agrees, stopping at one that is a whole
   * line (an ordinary leaf; for a last key, the shorter path still covers it).
   */
  const entryPath = (entry: Record<string, unknown>, listPath: string[]): string[] => {
    const members = Object.entries(entry).filter(([k]) => !k.startsWith('@'))
    let cur = listPath
    let keys = 0
    for (let i = 0; i < members.length; i++) {
      const [k, v] = members[i]
      if (!isScalar(v)) break
      const val = scalar(v)
      const next = [[...cur, val], [...cur, local(k), val]].find(c => {
        const key = norm(c)
        return key !== undefined && prefixes.has(key) && !full.has(key)
      })
      if (!next) break
      cur = next
      keys++
    }
    if (keys > 0) return cur
    const first = members[0]
    return first && isScalar(first[1]) ? [...listPath, scalar(first[1])] : listPath
  }
  const mark = (path: string[], annotation: unknown) => {
    const owners = ownersOf(annotation)
    if (owners.length === 0) return
    const p = normalizeSetPath(path)
    if (p) owned.set(p.join(SEP), owners)
  }

  const walk = (node: Record<string, unknown>, path: string[]) => {
    if ('@' in node) mark(path, node['@'])
    for (const [rawKey, value] of Object.entries(node)) {
      if (rawKey.startsWith('@')) continue
      const yangName = local(rawKey)
      const leafNote = node[`@${rawKey}`] ?? node[`@${yangName}`]
      const name = cliName(path, yangName)
      if (Array.isArray(value)) {
        if (value.length > 0 && value.every(v => v && typeof v === 'object' && !Array.isArray(v))) {
          // A list: NSO sends each entry's key leaves first.
          for (const entry of value as Record<string, unknown>[]) walk(entry, entryPath(entry, [...path, name]))
        } else if (value.length === 1 && value[0] === null) {
          mark([...path, name], leafNote) // empty leaf
        } else {
          // A leaf-list: one annotation per value, or one for the whole list.
          const notes = Array.isArray(leafNote) ? leafNote : null
          value.forEach((v, i) => mark([...path, name, scalar(v)], notes ? notes[i] : leafNote))
          if (!notes && leafNote !== undefined) mark([...path, name], leafNote)
        }
      } else if (value && typeof value === 'object') {
        walk(value as Record<string, unknown>, [...path, name])
      } else if (leafNote !== undefined) {
        mark([...path, name], leafNote)
      }
    }
  }

  let root = meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : {}
  // The device's config node itself (`tailf-ncs:config`, NSO's wrapper) is not part of any path.
  const keys = Object.keys(root)
  if (keys.length === 1 && local(keys[0]) === 'config' && root[keys[0]] && typeof root[keys[0]] === 'object') {
    root = root[keys[0]] as Record<string, unknown>
  }
  walk(root, base)

  const lineOwners: number[][] = []
  const lineCounts = services.map(() => 0)
  const hit = new Set<string>()
  for (const p of lines) {
    let found: number[] | undefined
    // The nearest owned node at or above the line: the longest owned prefix.
    for (let n = p.length; n >= 1 && !found; n--) {
      const key = p.slice(0, n).join(SEP)
      found = owned.get(key)
      if (found) hit.add(key)
    }
    const owners = found ?? []
    lineOwners.push(owners)
    for (const o of owners) lineCounts[o]++
  }
  // Owned nodes that no line falls under point at a path mismatch.
  const missing = [...owned.keys()].filter(k => !hit.has(k))
  const unmatched = missing.filter(k => !prefixes.has(k))
  return { services, lineOwners, lineCounts, unmatched: { count: unmatched.length, examples: unmatched.slice(0, 5).map(k => k.split(SEP).join(' ')) } }
}

export interface OverlayRun { start: number; end: number; owners: number[] }

/** Neighbouring owned lines with the same owners as one range (1-based lines), optionally only some services'. */
export function overlayRuns(lineOwners: number[][], only?: Set<number>): OverlayRun[] {
  const runs: OverlayRun[] = []
  let cur: OverlayRun | null = null
  lineOwners.forEach((all, i) => {
    const owners = only ? all.filter(o => only.has(o)) : all
    if (owners.length === 0) { cur = null; return }
    const line = i + 1
    if (cur && cur.end === line - 1 && cur.owners.length === owners.length && cur.owners.every((o, j) => o === owners[j])) cur.end = line
    else { cur = { start: line, end: line, owners }; runs.push(cur) }
  })
  return runs
}

/** NSO's service-list for a device: a JSON array, or one string in CLI form. */
export function parseServiceList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).flatMap(v => (v.trim().startsWith('[') ? splitBackpointerList(v) : [v.trim()])).filter(Boolean)
  if (typeof value === 'string') return splitBackpointerList(value)
  return []
}

/** Every service named by a backpointer anywhere in a metadata tree, once each, in order met. */
export function metaServices(meta: unknown): string[] {
  const seen = new Set<string>()
  const visit = (n: unknown) => {
    if (Array.isArray(n)) { n.forEach(visit); return }
    if (!n || typeof n !== 'object') return
    for (const [k, v] of Object.entries(n as Record<string, unknown>)) {
      if (k.startsWith('@')) { for (const id of backpointers(v)) seen.add(id) } else visit(v)
    }
  }
  visit(meta)
  return [...seen]
}
