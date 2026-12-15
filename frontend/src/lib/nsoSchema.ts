// Turns NSO's compiled YANG model (JSON-RPC `get_schema`) into a form model,
// and form values into a RESTCONF JSON payload (RFC 7951).
//
// Nothing here knows about any particular service or NED: every field, type,
// enum value and key comes from the schema NSO returns.

/** A node as NSO's `get_schema` returns it (only the fields we read). */
export interface NsoSchemaNode {
  kind?: string
  name?: string
  qname?: string
  info?: string | { string?: string }
  key?: string[] | boolean
  mandatory?: boolean
  config?: boolean
  readonly?: boolean
  hidden?: boolean
  presence?: boolean
  default?: string
  units?: string
  is_leafref?: boolean
  leafref_target?: string
  is_action_input?: boolean
  is_action_output?: boolean
  is_config_false_callpoint?: boolean
  type?: { name?: string; primitive?: boolean; namespace?: string }
  children?: NsoSchemaNode[]
  cases?: NsoSchemaNode[]
  [extra: string]: unknown
}

export interface NsoSchemaResult {
  meta?: { prefix?: string; keypath?: string; namespace?: string; types?: unknown }
  data?: NsoSchemaNode | NsoSchemaNode[]
}

export type NsoFieldKind = 'leaf' | 'leaf-list' | 'container' | 'list' | 'choice'

export type NsoInput = 'text' | 'number' | 'boolean' | 'empty' | 'enum'

export interface NsoField {
  kind: NsoFieldKind
  /** Local YANG name. */
  name: string
  /** YANG prefix of the module that defines the node ('' when unknown). */
  prefix: string
  description: string
  mandatory: boolean
  isKey: boolean
  default?: string
  units?: string
  // leaf / leaf-list
  input?: NsoInput
  /** Base YANG type name when NSO reports one (string, uint16, ...). */
  typeName?: string
  enumValues?: string[]
  isLeafref?: boolean
  /** Schema path the leafref points at, when NSO reports it. */
  leafrefTarget?: string
  // container
  presence?: boolean
  // list
  keys?: string[]
  // container / list
  children?: NsoField[]
  // choice
  cases?: { name: string; children: NsoField[] }[]
}

/** Values for a set of sibling fields, keyed by local name. */
export type NsoValues = { [name: string]: NsoValue }
export type NsoValue =
  | string
  | boolean
  | string[]
  | NsoValues
  | NsoValues[]
  | undefined

const INT_TYPES = new Set(['int8', 'int16', 'int32', 'uint8', 'uint16', 'uint32'])
/** RFC 7951: 64-bit integers and decimals travel as JSON strings. */
const STRING_NUMBER_TYPES = new Set(['int64', 'uint64', 'decimal64'])
const PRIMITIVES = new Set([
  ...INT_TYPES, ...STRING_NUMBER_TYPES, 'string', 'boolean', 'empty', 'enumeration', 'binary', 'bits',
  'union', 'identityref', 'instance-identifier', 'leafref',
])

export function infoText(info: NsoSchemaNode['info']): string {
  if (!info) return ''
  if (typeof info === 'string') return info
  return typeof info.string === 'string' ? info.string : ''
}

function splitQName(node: NsoSchemaNode, parentPrefix: string): { prefix: string; name: string } {
  const q = node.qname ?? node.name ?? ''
  const i = q.indexOf(':')
  if (i > 0) return { prefix: q.slice(0, i), name: node.name ?? q.slice(i + 1) }
  return { prefix: parentPrefix, name: node.name ?? q }
}

/** `meta.types` is documented as an array of one-key objects; accept a plain object too. */
function typeTable(types: unknown): Map<string, unknown> {
  const table = new Map<string, unknown>()
  const add = (obj: unknown) => {
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) table.set(k, v)
    }
  }
  if (Array.isArray(types)) types.forEach(add)
  else add(types)
  return table
}

/** Every enumeration label found anywhere in a type stack. */
function collectEnumLabels(stack: unknown, out: string[]): void {
  if (Array.isArray(stack)) {
    stack.forEach(s => collectEnumLabels(s, out))
    return
  }
  if (!stack || typeof stack !== 'object') return
  for (const [k, v] of Object.entries(stack as Record<string, unknown>)) {
    if (k === 'enumeration') {
      const items = Array.isArray(v) ? v : [v]
      for (const item of items) {
        const label = typeof item === 'string' ? item
          : item && typeof item === 'object' ? (item as { label?: unknown }).label : undefined
        if (typeof label === 'string' && !out.includes(label)) out.push(label)
      }
    } else {
      collectEnumLabels(v, out)
    }
  }
}

/** The first primitive type name in a type stack. */
function findPrimitive(stack: unknown): string | undefined {
  if (Array.isArray(stack)) {
    for (const s of stack) {
      const hit = findPrimitive(s)
      if (hit) return hit
    }
    return undefined
  }
  if (!stack || typeof stack !== 'object') return undefined
  const obj = stack as Record<string, unknown>
  if (typeof obj.name === 'string' && PRIMITIVES.has(obj.name)) return obj.name
  if ('union' in obj) return 'union'
  for (const v of Object.values(obj)) {
    const hit = findPrimitive(v)
    if (hit) return hit
  }
  return undefined
}

function leafTyping(node: NsoSchemaNode, types: Map<string, unknown>): Pick<NsoField, 'input' | 'typeName' | 'enumValues'> {
  const declared = node.type?.name
  const bare = declared?.includes(':') ? declared.slice(declared.indexOf(':') + 1) : declared
  const stack = declared !== undefined ? types.get(declared) : undefined
  const enumValues: string[] = []
  collectEnumLabels(stack, enumValues)
  const typeName = (declared && PRIMITIVES.has(declared) ? declared : undefined)
    ?? findPrimitive(stack)
    ?? (bare && PRIMITIVES.has(bare) ? bare : undefined)

  // A union can mix enum labels with free values, so keep it a text field.
  if (enumValues.length > 0 && typeName !== 'union') return { input: 'enum', typeName: 'enumeration', enumValues }
  if (typeName === 'boolean') return { input: 'boolean', typeName }
  if (typeName === 'empty') return { input: 'empty', typeName }
  if (typeName && (INT_TYPES.has(typeName) || STRING_NUMBER_TYPES.has(typeName))) return { input: 'number', typeName }
  return { input: 'text', typeName, enumValues: enumValues.length ? enumValues : undefined }
}

function isConfig(node: NsoSchemaNode): boolean {
  return node.config !== false && node.readonly !== true && node.is_config_false_callpoint !== true
    && node.hidden !== true && node.is_action_output !== true
}

function buildField(node: NsoSchemaNode, parentPrefix: string, types: Map<string, unknown>, keyNames: string[]): NsoField | null {
  const kind = node.kind
  if (!kind || !node.name) return null
  const { prefix, name } = splitQName(node, parentPrefix)
  const base = {
    name,
    prefix,
    description: infoText(node.info),
    mandatory: node.mandatory === true,
    isKey: kind === 'key' || keyNames.includes(name),
    default: typeof node.default === 'string' ? node.default : undefined,
    units: typeof node.units === 'string' ? node.units : undefined,
  }
  switch (kind) {
    case 'leaf':
    case 'key':
      if (!isConfig(node)) return null
      return { ...base, kind: 'leaf', ...leafTyping(node, types), isLeafref: node.is_leafref === true || !!leafrefTargetOf(node), leafrefTarget: leafrefTargetOf(node) }
    case 'leaf-list':
      if (!isConfig(node)) return null
      return { ...base, kind: 'leaf-list', ...leafTyping(node, types), isLeafref: node.is_leafref === true || !!leafrefTargetOf(node), leafrefTarget: leafrefTargetOf(node) }
    case 'container': {
      if (!isConfig(node)) return null
      const children = buildFields(node.children, prefix, types, [])
      if (children.length === 0 && node.presence !== true) return null
      return { ...base, kind: 'container', presence: node.presence === true, children }
    }
    case 'list':
    case 'list-entry': {
      if (!isConfig(node)) return null
      const keys = listKeys(node)
      return { ...base, kind: 'list', keys, children: buildFields(node.children, prefix, types, keys) }
    }
    case 'choice': {
      const cases = (node.cases ?? node.children ?? [])
        .filter(c => c && c.name)
        .map(c => ({
          name: c.name as string,
          children: c.kind === 'case' || c.children ? buildFields(c.children, prefix, types, keyNames) : buildFields([c], prefix, types, keyNames),
        }))
        .filter(c => c.children.length > 0)
      if (cases.length === 0) return null
      return { ...base, kind: 'choice', cases }
    }
    default:
      // action, notification, access-denies, module ...
      return null
  }
}

function buildFields(nodes: NsoSchemaNode[] | undefined, parentPrefix: string, types: Map<string, unknown>, keyNames: string[]): NsoField[] {
  const fields: NsoField[] = []
  for (const node of nodes ?? []) {
    const f = buildField(node, parentPrefix, types, keyNames)
    if (f) fields.push(f)
  }
  // Keys first, in key order; everything else keeps the model's order.
  return [
    ...keyNames.map(k => fields.find(f => f.name === k)).filter((f): f is NsoField => !!f),
    ...fields.filter(f => !keyNames.includes(f.name)),
  ]
}

function listKeys(node: NsoSchemaNode): string[] {
  if (Array.isArray(node.key)) return node.key.filter((k): k is string => typeof k === 'string')
  return (node.children ?? []).filter(c => c.kind === 'key' && c.name).map(c => c.name as string)
}

/** The root schema node, whether NSO sent `data` as one node or as a child array. */
/** Where a leafref points: NSO 6.x sends `leafref_targets` (a list), older releases `leafref_target`. */
export function leafrefTargetOf(node: NsoSchemaNode): string | undefined {
  if (typeof node.leafref_target === 'string' && node.leafref_target) return node.leafref_target
  const many = node.leafref_targets
  return Array.isArray(many) && typeof many[0] === 'string' ? many[0] : undefined
}

export function schemaRoot(schema: NsoSchemaResult): NsoSchemaNode | null {
  const d = schema.data
  if (!d) return null
  if (Array.isArray(d)) return d.length === 1 && d[0].children ? d[0] : { kind: 'container', name: '', children: d }
  return d
}

/**
 * YANG prefix -> XML namespace for every node in a schema tree. NED schemas
 * mounted under a device carry their own modules, which NSO's global prefix
 * map does not list; the namespace is how their module names are found.
 */
export function collectPrefixNamespaces(root: NsoSchemaNode | null): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (node: NsoSchemaNode) => {
    const q = node.qname ?? ''
    const i = q.indexOf(':')
    if (i > 0 && typeof node.namespace === 'string' && !out.has(q.slice(0, i))) out.set(q.slice(0, i), node.namespace)
    for (const c of node.children ?? []) walk(c)
    for (const c of node.cases ?? []) walk(c)
  }
  if (root) walk(root)
  return out
}

/**
 * Build the form model for the node a `get_schema` call targeted. For a list
 * (or one of its entries) the result describes one entry: `keys` + `children`.
 */
export function buildFormModel(schema: NsoSchemaResult): NsoField | null {
  const root = schemaRoot(schema)
  if (!root) return null
  const types = typeTable(schema.meta?.types)
  const metaPrefix = schema.meta?.prefix ?? ''
  if (root.kind === 'action') {
    const inputs = (root.children ?? []).filter(c => c.is_action_input === true || c.is_action_output !== true)
    const { prefix, name } = splitQName(root, metaPrefix)
    return {
      kind: 'container', name, prefix, description: infoText(root.info), mandatory: false, isKey: false,
      children: buildFields(inputs, prefix, types, []),
    }
  }
  const field = buildField({ ...root, name: root.name || 'data' }, metaPrefix, types, [])
  if (field) return field
  // A container whose children are all read-only still needs a root.
  const { prefix, name } = splitQName(root, metaPrefix)
  return { kind: 'container', name, prefix, description: infoText(root.info), mandatory: false, isKey: false, children: [] }
}

/** Names and descriptions of the actions directly under a schema node. */
export function schemaActions(schema: NsoSchemaResult): { name: string; description: string }[] {
  const root = schemaRoot(schema)
  return (root?.children ?? [])
    .filter(c => c.kind === 'action' && c.name && c.hidden !== true)
    .map(c => ({ name: c.name as string, description: infoText(c.info) }))
}

// === Values -> RFC 7951 JSON ===

function isBlank(v: NsoValue): boolean {
  return v === undefined || v === '' || (Array.isArray(v) && v.length === 0)
}

function leafJson(field: NsoField, raw: string): unknown {
  const t = field.typeName
  if (t === 'boolean') return raw === 'true'
  if (t && INT_TYPES.has(t) && /^-?\d+$/.test(raw.trim())) return Number(raw.trim())
  return raw
}

/** JSON member name: module-qualified when the module differs from the parent's. */
function memberName(field: NsoField, parentPrefix: string, moduleOf: (prefix: string) => string): string {
  return field.prefix && field.prefix !== parentPrefix ? `${moduleOf(field.prefix)}:${field.name}` : field.name
}

/**
 * Encode the values of sibling fields as a JSON object. Empty leaves, empty
 * lists and containers with nothing set are left out, so NSO applies its own
 * defaults.
 */
export function valuesToJson(
  fields: NsoField[],
  values: NsoValues,
  parentPrefix: string,
  moduleOf: (prefix: string) => string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const field of fields) {
    const v = values[field.name]
    const key = memberName(field, parentPrefix, moduleOf)
    switch (field.kind) {
      case 'leaf':
        if (field.input === 'empty') {
          if (v === true) out[key] = [null]
        } else if (field.input === 'boolean') {
          if (typeof v === 'boolean') out[key] = v
          else if (v === 'true' || v === 'false') out[key] = v === 'true'
        } else if (typeof v === 'string' && v !== '') {
          out[key] = leafJson(field, v)
        }
        break
      case 'leaf-list':
        if (Array.isArray(v) && v.length > 0) {
          out[key] = (v as unknown[]).filter((x): x is string => typeof x === 'string' && x !== '').map(x => leafJson(field, x))
          if ((out[key] as unknown[]).length === 0) delete out[key]
        }
        break
      case 'container': {
        const group = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as NsoValues
        const inner = valuesToJson(field.children ?? [], group, field.prefix, moduleOf)
        if (Object.keys(inner).length > 0 || (field.presence && group.__present === true)) out[key] = inner
        break
      }
      case 'list':
        if (Array.isArray(v) && v.length > 0) {
          const rows = (v as NsoValues[])
            .map(row => valuesToJson(field.children ?? [], row ?? {}, field.prefix, moduleOf))
            .filter(row => Object.keys(row).length > 0)
          if (rows.length > 0) out[key] = rows
        }
        break
      case 'choice': {
        // Choices and cases are not data nodes: the active case's children sit
        // directly in the parent object.
        const group = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as NsoValues
        const active = typeof group.__case === 'string' ? group.__case : field.cases?.[0]?.name
        const chosen = field.cases?.find(c => c.name === active)
        if (chosen) Object.assign(out, valuesToJson(chosen.children, group, parentPrefix, moduleOf))
        break
      }
    }
  }
  return out
}

/** Mandatory leaves and list keys with no value, as dotted paths. */
export function missingMandatory(fields: NsoField[], values: NsoValues, trail: string[] = []): string[] {
  const missing: string[] = []
  for (const field of fields) {
    const v = values[field.name]
    const here = [...trail, field.name]
    if (field.kind === 'leaf' || field.kind === 'leaf-list') {
      const required = field.isKey || (field.mandatory && field.default === undefined)
      if (required && field.input !== 'empty' && field.input !== 'boolean' && isBlank(v)) missing.push(here.join('.'))
    } else if (field.kind === 'container') {
      const group = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as NsoValues
      // Mandatory nodes inside an unused presence container do not apply.
      if (!field.presence || group.__present === true || Object.keys(group).length > 0) {
        missing.push(...missingMandatory(field.children ?? [], group, here))
      }
    } else if (field.kind === 'list') {
      ;(Array.isArray(v) ? (v as NsoValues[]) : []).forEach((row, i) => {
        missing.push(...missingMandatory(field.children ?? [], row ?? {}, [...trail, `${field.name}[${i + 1}]`]))
      })
    } else if (field.kind === 'choice') {
      const group = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as NsoValues
      const active = typeof group.__case === 'string' ? group.__case : field.cases?.[0]?.name
      const chosen = field.cases?.find(c => c.name === active)
      if (chosen) missing.push(...missingMandatory(chosen.children, group, trail))
    }
  }
  return missing
}

// === RFC 7951 JSON -> values (editing an existing instance) ===

function localMember(obj: Record<string, unknown>, name: string): unknown {
  if (name in obj) return obj[name]
  for (const [k, v] of Object.entries(obj)) {
    const i = k.indexOf(':')
    if (i > 0 && k.slice(i + 1) === name) return v
  }
  return undefined
}

/** Load a RESTCONF JSON object into form values for the given sibling fields. */
export function jsonToValues(fields: NsoField[], json: Record<string, unknown>): NsoValues {
  const out: NsoValues = {}
  for (const field of fields) {
    if (field.kind === 'choice') {
      let best: { name: string; values: NsoValues; hits: number } | null = null
      for (const c of field.cases ?? []) {
        const values = jsonToValues(c.children, json)
        const hits = Object.keys(values).length
        if (hits > 0 && (!best || hits > best.hits)) best = { name: c.name, values, hits }
      }
      if (best) out[field.name] = { ...best.values, __case: best.name }
      continue
    }
    const raw = localMember(json, field.name)
    if (raw === undefined || raw === null) continue
    switch (field.kind) {
      case 'leaf':
        if (field.input === 'empty') out[field.name] = true
        else if (field.input === 'boolean') out[field.name] = raw === true || raw === 'true'
        else out[field.name] = String(raw)
        break
      case 'leaf-list':
        if (Array.isArray(raw)) out[field.name] = raw.map(x => String(x))
        break
      case 'container':
        if (typeof raw === 'object' && !Array.isArray(raw)) {
          const inner = jsonToValues(field.children ?? [], raw as Record<string, unknown>)
          out[field.name] = field.presence ? { ...inner, __present: true } : inner
        }
        break
      case 'list':
        if (Array.isArray(raw)) {
          out[field.name] = raw
            .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r))
            .map(r => jsonToValues(field.children ?? [], r))
        }
        break
    }
  }
  return out
}

// === Keypaths ===

export interface KeypathSegment {
  /** YANG prefix, when the keypath names one for this node. */
  prefix?: string
  name: string
  keys?: string[]
}

/** Split the keys inside `{...}`: space separated, double-quoted when they contain spaces. */
function splitKeys(inner: string): string[] {
  const keys: string[] = []
  let cur = ''
  let quoted = false
  let any = false
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (quoted) {
      if (ch === '\\' && i + 1 < inner.length) cur += inner[++i]
      else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"') {
      quoted = true
      any = true
    } else if (ch === ' ') {
      if (cur !== '' || any) keys.push(cur)
      cur = ''
      any = false
    } else {
      cur += ch
    }
  }
  if (cur !== '' || any) keys.push(cur)
  return keys
}

/** Parse an NSO keypath such as `/ncs:devices/device{ce0}/config`. */
export function parseKeypath(keypath: string): KeypathSegment[] {
  const segments: KeypathSegment[] = []
  let i = 0
  const s = keypath.trim()
  while (i < s.length) {
    if (s[i] === '/') { i++; continue }
    let j = i
    while (j < s.length && s[j] !== '/' && s[j] !== '{') j++
    const qname = s.slice(i, j)
    const colon = qname.indexOf(':')
    const seg: KeypathSegment = colon > 0
      ? { prefix: qname.slice(0, colon), name: qname.slice(colon + 1) }
      : { name: qname }
    if (s[j] === '{') {
      let k = j + 1
      let quoted = false
      while (k < s.length && (quoted || s[k] !== '}')) {
        if (s[k] === '\\') k++
        else if (s[k] === '"') quoted = !quoted
        k++
      }
      seg.keys = splitKeys(s.slice(j + 1, k))
      j = k + 1
    }
    if (seg.name) segments.push(seg)
    i = j
  }
  return segments
}

function quoteKey(key: string): string {
  return /[\s"{}\\]/.test(key) || key === '' ? `"${key.replace(/(["\\])/g, '\\$1')}"` : key
}

/**
 * Split the key group of the last list entry off a keypath:
 * `/l3vpn:vpn/l3vpn{acme}` -> base `/l3vpn:vpn/l3vpn`, keys [`acme`].
 * `keys` is null when the keypath does not end in a key group.
 */
export function splitInstanceKeypath(keypath: string): { base: string; keys: string[] | null } {
  const kp = keypath.trim()
  if (!kp.endsWith('}')) return { base: kp, keys: null }
  let start = -1
  let quoted = false
  for (let i = 0; i < kp.length; i++) {
    const ch = kp[i]
    if (quoted) {
      if (ch === '\\') i++
      else if (ch === '"') quoted = false
    } else if (ch === '"') quoted = true
    else if (ch === '{') start = i
    else if (ch === '}' && i !== kp.length - 1) start = -1
  }
  if (start < 0) return { base: kp, keys: null }
  return { base: kp.slice(0, start), keys: splitKeys(kp.slice(start + 1, -1)) }
}

/** `base` plus the keys of one list entry: `/l3vpn:vpn/l3vpn` + [`acme`] -> `/l3vpn:vpn/l3vpn{acme}`. */
export function keypathWithKeys(base: string, keys: string[]): string {
  return `${base}{${keys.map(quoteKey).join(' ')}}`
}

/**
 * Convert an instance-identifier (`/x:svc[x:name='acme']`, as NSO reports in
 * `service-list`) to a keypath (`/x:svc{acme}`). Keypaths pass through.
 */
export function instanceIdToKeypath(id: string): string {
  let out = ''
  let keys: string[] = []
  let i = 0
  const flush = () => {
    if (keys.length > 0) out = keypathWithKeys(out, keys)
    keys = []
  }
  while (i < id.length) {
    const ch = id[i]
    if (ch === '[') {
      const eq = id.indexOf('=', i)
      let j = eq + 1
      while (id[j] === ' ') j++
      const q = id[j]
      let value: string
      if (q === "'" || q === '"') {
        const end = id.indexOf(q, j + 1)
        value = id.slice(j + 1, end)
        i = id.indexOf(']', end) + 1
      } else {
        const end = id.indexOf(']', j)
        value = id.slice(j, end).trim()
        i = end + 1
      }
      keys.push(value)
      continue
    }
    flush()
    if (ch === '{') {
      const end = id.indexOf('}', i)
      out += id.slice(i, end + 1)
      i = end + 1
      continue
    }
    out += ch
    i++
  }
  flush()
  return out
}

/**
 * Convert a keypath to a path under the RESTCONF `data` resource. Keypaths
 * name YANG prefixes; RESTCONF wants module names, so `moduleOf` maps one to
 * the other.
 */
export function keypathToRestconf(keypath: string | KeypathSegment[], moduleOf: (prefix: string) => string): string {
  const segments = typeof keypath === 'string' ? parseKeypath(keypath) : keypath
  let lastModule = ''
  return segments.map((seg, idx) => {
    const module = seg.prefix ? moduleOf(seg.prefix) : ''
    let part = seg.name
    if (module && (idx === 0 || module !== lastModule)) part = `${module}:${seg.name}`
    if (module) lastModule = module
    if (seg.keys && seg.keys.length > 0) part += `=${seg.keys.map(k => encodeURIComponent(k)).join(',')}`
    return `/${part}`
  }).join('')
}

/** Build a prefix -> module lookup from `get_module_prefix_map` (module -> prefix). */
export function prefixResolver(moduleToPrefix: Record<string, string> | null | undefined): (prefix: string) => string {
  const byPrefix = new Map<string, string>()
  for (const [module, prefix] of Object.entries(moduleToPrefix ?? {})) {
    if (typeof prefix === 'string' && !byPrefix.has(prefix)) byPrefix.set(prefix, module)
  }
  // An unknown prefix is most often already a module name.
  return prefix => byPrefix.get(prefix) ?? prefix
}

/** The key values of one list row, in key order; null if any key is unset. */
export function rowKeys(field: NsoField, row: NsoValues): string[] | null {
  const keys: string[] = []
  for (const k of field.keys ?? []) {
    const v = row[k]
    if (typeof v !== 'string' || v === '') return null
    keys.push(v)
  }
  return keys
}

// === Edit requests ===

export interface NsoEditRequest {
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** Path relative to the RESTCONF root. */
  path: string
  body?: Record<string, unknown>
}

/**
 * The RESTCONF request that writes one model instance.
 *
 * - list, `create`: POST the entry to the list's parent, so NSO refuses (409)
 *   when an entry with the same keys already exists.
 * - list, `replace`: PUT the entry at its own path (`existingKeys`).
 * - container: PATCH (merge), so siblings the form does not show are kept.
 */
export function buildEditRequest(
  model: NsoField,
  keypath: string,
  values: NsoValues,
  moduleOf: (prefix: string) => string,
  mode: 'create' | 'replace',
  existingKeys?: string[],
): NsoEditRequest {
  const segments = parseKeypath(keypath).map(s => ({ ...s, keys: undefined as string[] | undefined }))
  const last = segments[segments.length - 1]
  const prefix = model.prefix || [...segments].reverse().find(s => s.prefix)?.prefix || ''
  const member = prefix ? `${moduleOf(prefix)}:${model.name}` : model.name
  const inner = valuesToJson(model.children ?? [], values, prefix, moduleOf)
  if (model.kind !== 'list') {
    return { method: 'PATCH', path: `/data${keypathToRestconf(segments, moduleOf)}`, body: { [member]: inner } }
  }
  if (mode === 'create') {
    return { method: 'POST', path: `/data${keypathToRestconf(segments.slice(0, -1), moduleOf)}`, body: { [member]: [inner] } }
  }
  const keys = existingKeys ?? rowKeys(model, values) ?? []
  const target = [...segments.slice(0, -1), { ...last, keys }]
  return { method: 'PUT', path: `/data${keypathToRestconf(target, moduleOf)}`, body: { [member]: [inner] } }
}

/** RESTCONF path (relative to the root) of one existing list entry or container. */
export function instancePath(keypath: string, keys: string[] | undefined, moduleOf: (prefix: string) => string): string {
  const segments = parseKeypath(keypath)
  if (keys && keys.length > 0 && segments.length > 0) segments[segments.length - 1] = { ...segments[segments.length - 1], keys }
  return `/data${keypathToRestconf(segments, moduleOf)}`
}

/** The first list entry (or the container object) inside a RESTCONF GET body. */
export function firstInstance(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const top = Object.values(body as Record<string, unknown>)[0]
  const entry = Array.isArray(top) ? top[0] : top
  return entry && typeof entry === 'object' && !Array.isArray(entry) ? (entry as Record<string, unknown>) : null
}

// === Model summary (for the AI assistant) ===

export interface NsoFieldSummary {
  name: string
  kind: NsoFieldKind
  type?: string
  key?: true
  mandatory?: true
  default?: string
  enum?: string[]
  leafref?: string
  presence?: true
  keys?: string[]
  children?: NsoFieldSummary[]
  cases?: { name: string; children: NsoFieldSummary[] }[]
}

/** A compact description of form fields: enough to build a payload, no prose. */
export function summarizeFields(fields: NsoField[]): NsoFieldSummary[] {
  return fields.map(f => {
    const s: NsoFieldSummary = { name: f.name, kind: f.kind }
    if (f.typeName) s.type = f.typeName
    if (f.isKey) s.key = true
    if (f.mandatory) s.mandatory = true
    if (f.default !== undefined) s.default = f.default
    if (f.enumValues?.length) s.enum = f.enumValues
    if (f.leafrefTarget) s.leafref = f.leafrefTarget
    if (f.presence) s.presence = true
    if (f.keys?.length) s.keys = f.keys
    if (f.children?.length) s.children = summarizeFields(f.children)
    if (f.cases?.length) s.cases = f.cases.map(c => ({ name: c.name, children: summarizeFields(c.children) }))
    return s
  })
}
