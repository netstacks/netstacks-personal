// Cisco NSO integration client (user-side, standalone mode).
//
// The agent makes every call to NSO by source id, using the URL and
// username/password on the source's API Resource, so the password never
// reaches the webview. RESTCONF carries data and edits; JSON-RPC carries the
// compiled YANG model the service forms are built from.
import { getClient, getCurrentMode } from './client'
import { sharedAsync } from '../lib/inflight'
import {
  collectPrefixNamespaces, keypathToRestconf, keypathWithKeys, prefixResolver, schemaRoot,
  type NsoSchemaResult,
} from '../lib/nsoSchema'
import type { CliFlavor, Protocol } from './sessions'
import { matchDevicesForSession } from '../lib/nsoDevice'
import { dataRoots, type DataRoot } from '../lib/nsoBrowse'
import { formatNsoText } from '../lib/nsoFormat'

export interface NsoSource {
  id: string
  name: string
  api_resource_id: string
  /** The NSO server's own SSH CLI and Web UI; unset ones default from the API Resource (see lib/nsoAccess). */
  cli_host?: string | null
  cli_port?: number | null
  cli_profile_id?: string | null
  webui_url?: string | null
  created_at: string
  updated_at: string
}

export interface TestNsoResponse {
  success: boolean
  message: string
  version: string | null
}

export interface NsoRestconfResponse {
  ok: boolean
  /** HTTP status from NSO; 0 when NSO could not be reached. */
  status: number
  data: unknown
  text: string | null
  error: string | null
  dry_run: boolean
  /** A dry-run that succeeded without this may have been committed. */
  dry_run_confirmed: boolean
}

export type NsoDryRunFormat = 'native' | 'cli' | 'xml'

export interface NsoRestconfRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'
  /** Path relative to the RESTCONF root, e.g. `/data/tailf-ncs:devices`. */
  path: string
  body?: unknown
  /** An XML body (sent as application/yang-data+xml) instead of `body`. */
  body_xml?: string
  dry_run?: NsoDryRunFormat
}

const NOT_IN_ENTERPRISE = 'Cisco NSO sources are not available in enterprise mode'

function apiError(err: unknown, fallback: string): Error {
  const axiosErr = err as { response?: { data?: { error?: string } }; message?: string }
  return new Error(axiosErr.response?.data?.error || axiosErr.message || fallback)
}

// === Sources ===

export const listNsoSources = sharedAsync('nso:sources', async (): Promise<NsoSource[]> => {
  if (getCurrentMode() === 'enterprise') return []
  const { data } = await getClient().http.get('/nso-sources')
  return data
})

export type NsoSourceAccessUpdate = { cli_host?: string; cli_port?: number; cli_profile_id?: string; webui_url?: string }

export async function createNsoSource(name: string, api_resource_id: string, access: NsoSourceAccessUpdate = {}): Promise<NsoSource> {
  if (getCurrentMode() === 'enterprise') throw new Error(NOT_IN_ENTERPRISE)
  try {
    const { data } = await getClient().http.post('/nso-sources', { name, api_resource_id, ...access })
    return data
  } catch (err) {
    throw apiError(err, 'Failed to create NSO source')
  }
}

/** Access fields: an empty string (port 0) clears the value. */
export async function updateNsoSource(id: string, update: { name?: string; api_resource_id?: string } & NsoSourceAccessUpdate): Promise<NsoSource> {
  if (getCurrentMode() === 'enterprise') throw new Error(NOT_IN_ENTERPRISE)
  try {
    const { data } = await getClient().http.put(`/nso-sources/${id}`, update)
    return data
  } catch (err) {
    throw apiError(err, 'Failed to update NSO source')
  }
}

export async function deleteNsoSource(id: string): Promise<void> {
  if (getCurrentMode() === 'enterprise') throw new Error(NOT_IN_ENTERPRISE)
  try {
    await getClient().http.delete(`/nso-sources/${id}`)
  } catch (err) {
    throw apiError(err, 'Failed to delete NSO source')
  }
}

export async function testNsoSource(id: string): Promise<TestNsoResponse> {
  if (getCurrentMode() === 'enterprise') return { success: false, message: NOT_IN_ENTERPRISE, version: null }
  try {
    const { data } = await getClient().http.post(`/nso-sources/${id}/test`)
    return data
  } catch (err) {
    return { success: false, message: apiError(err, 'Test failed').message, version: null }
  }
}

// === Transport ===

/** One RESTCONF request to NSO. HTTP errors from NSO come back as `ok: false`, not as a throw. */
export async function nsoRestconf(sourceId: string, req: NsoRestconfRequest): Promise<NsoRestconfResponse> {
  if (getCurrentMode() === 'enterprise') throw new Error(NOT_IN_ENTERPRISE)
  try {
    const { data } = await getClient().http.post(`/nso-sources/${sourceId}/restconf`, req)
    return data
  } catch (err) {
    throw apiError(err, 'NSO request failed')
  }
}

/** Dry-runs device-config CLI in NSO's CLI (load, dry-run, revert). Nothing
 *  is committed. Used by the MOP Test Terminal. */
export async function nsoCliDryRun(sourceId: string, text: string, format: NsoDryRunFormat = 'cli'): Promise<{ ok: boolean; output: string; error: string | null }> {
  if (getCurrentMode() === 'enterprise') throw new Error(NOT_IN_ENTERPRISE)
  try {
    const { data } = await getClient().http.post(`/nso-sources/${sourceId}/cli-dry-run`, { text, format })
    return data
  } catch (err) {
    throw apiError(err, 'NSO dry-run failed')
  }
}

export interface NsoJsonRpcCall {
  method: string
  params?: Record<string, unknown>
}

export interface NsoJsonRpcResult {
  ok: boolean
  result: unknown
  error: string | null
}

/** Read-only JSON-RPC calls, run in one NSO session and one read transaction. */
export async function nsoJsonRpc(sourceId: string, calls: NsoJsonRpcCall[]): Promise<NsoJsonRpcResult[]> {
  if (getCurrentMode() === 'enterprise') throw new Error(NOT_IN_ENTERPRISE)
  try {
    const { data } = await getClient().http.post(`/nso-sources/${sourceId}/jsonrpc`, { calls })
    return data.results
  } catch (err) {
    throw apiError(err, 'NSO request failed')
  }
}

function unwrap<T>(r: NsoJsonRpcResult | undefined, what: string): T {
  if (!r || !r.ok) throw new Error(r?.error || `NSO did not return ${what}`)
  return r.result as T
}

// === Model (YANG) ===

const prefixMaps = new Map<string, Promise<Record<string, string>>>()

/** module name -> YANG prefix for one NSO source (cached for the app run). */
export function nsoModulePrefixes(sourceId: string): Promise<Record<string, string>> {
  let p = prefixMaps.get(sourceId)
  if (!p) {
    p = nsoJsonRpc(sourceId, [{ method: 'get_module_prefix_map' }])
      .then(([r]) => unwrap<Record<string, string>>(r, 'the module list'))
    p.catch(() => prefixMaps.delete(sourceId))
    prefixMaps.set(sourceId, p)
  }
  return p
}

/** prefix -> module name lookup for one NSO source (cached for the app run). */
export function nsoModuleResolver(sourceId: string): Promise<(prefix: string) => string> {
  return nsoModulePrefixes(sourceId).then(prefixResolver)
}

const nedModuleMaps = new Map<string, Promise<Map<string, string>>>()

/**
 * namespace -> module name for the modules of one NED, read from NSO's
 * `devices/ned-ids` (cached for the app run).
 */
export function nsoNedModules(sourceId: string, nedKey: string): Promise<Map<string, string>> {
  const cacheKey = `${sourceId}\n${nedKey}`
  let p = nedModuleMaps.get(cacheKey)
  if (!p) {
    p = nsoRestconf(sourceId, {
      method: 'GET',
      path: `/data/tailf-ncs:devices/ned-ids/ned-id=${encodeURIComponent(nedKey)}/module?fields=name;namespace`,
    }).then(res => {
      if (!res.ok) throw new Error(res.error || `NSO returned HTTP ${res.status}`)
      const body = (res.data ?? {}) as Record<string, unknown>
      const list = body['tailf-ncs:module'] ?? body.module
      const map = new Map<string, string>()
      for (const m of Array.isArray(list) ? list : []) {
        const o = m as { name?: unknown; namespace?: unknown }
        if (typeof o.name === 'string' && typeof o.namespace === 'string') map.set(o.namespace, o.name)
      }
      return map
    })
    p.catch(() => nedModuleMaps.delete(cacheKey))
    nedModuleMaps.set(cacheKey, p)
  }
  return p
}

/**
 * prefix -> module name for paths below one device: NED prefixes resolve
 * through the namespaces in `schemas` and the NED's module table; NSO's own
 * prefixes (ncs, ...) through the global prefix map.
 */
export async function nsoDeviceModuleResolver(
  sourceId: string,
  nedKey: string | null,
  schemas: (NsoSchemaResult | null)[],
): Promise<(prefix: string) => string> {
  const [global, nedModules] = await Promise.all([
    nsoModuleResolver(sourceId),
    nedKey ? nsoNedModules(sourceId, nedKey).catch(() => new Map<string, string>()) : Promise.resolve(new Map<string, string>()),
  ])
  const nsOf = new Map<string, string>()
  for (const s of schemas) {
    if (!s) continue
    for (const [prefix, ns] of collectPrefixNamespaces(schemaRoot(s))) if (!nsOf.has(prefix)) nsOf.set(prefix, ns)
  }
  return prefix => {
    const ns = nsOf.get(prefix)
    const ned = ns ? nedModules.get(ns) : undefined
    return ned ?? global(prefix)
  }
}

export interface NsoServicePoint {
  /** Keypath of the service list or container, e.g. `/l3vpn:vpn/l3vpn`. */
  path: string
  /** Key leaf names when the service is a list. */
  keys: string[]
  description: string
}

/** The first array in a JSON-RPC result that may be the array itself or wrap it. */
function firstArray(result: unknown): unknown[] {
  if (Array.isArray(result)) return result
  if (result && typeof result === 'object') {
    for (const v of Object.values(result as Record<string, unknown>)) if (Array.isArray(v)) return v
  }
  return []
}

/** Every service NSO has loaded, as declared by its packages' service points. */
export async function listNsoServicePoints(sourceId: string): Promise<NsoServicePoint[]> {
  const [r] = await nsoJsonRpc(sourceId, [{ method: 'get_service_points' }])
  return firstArray(unwrap<unknown>(r, 'the service list'))
    .map((item): NsoServicePoint | null => {
      if (!item || typeof item !== 'object') return null
      const o = item as { path?: unknown; keys?: unknown; description?: unknown }
      if (typeof o.path !== 'string') return null
      return {
        path: o.path,
        keys: Array.isArray(o.keys) ? o.keys.filter((k): k is string => typeof k === 'string') : [],
        description: typeof o.description === 'string' ? o.description : '',
      }
    })
    .filter((p): p is NsoServicePoint => p !== null)
    .sort((a, b) => a.path.localeCompare(b.path))
}

export interface NsoModel {
  schema: NsoSchemaResult
  /** Key tuples of the existing entries when the path is a list; null otherwise or when unreadable. */
  instances: string[][] | null
}

/**
 * The YANG model at a keypath, plus the keys of its existing entries when it
 * is a list. `levels` bounds how deep NSO descends (-1 = the whole subtree).
 */
export async function getNsoModel(sourceId: string, keypath: string, opts: { levels?: number; withInstances?: boolean } = {}): Promise<NsoModel> {
  const calls: NsoJsonRpcCall[] = [
    { method: 'get_schema', params: { path: keypath, levels: opts.levels ?? -1, insert_values: false, evaluate_when_entries: false } },
  ]
  if (opts.withInstances) calls.push({ method: 'get_list_keys', params: { path: keypath, chunk_size: 500 } })
  const results = await nsoJsonRpc(sourceId, calls)
  const schema = unwrap<NsoSchemaResult>(results[0], 'the model')
  let instances: string[][] | null = null
  if (opts.withInstances && results[1]?.ok) {
    const keys = (results[1].result as { keys?: unknown } | null)?.keys
    if (Array.isArray(keys)) {
      instances = keys.map(k => (Array.isArray(k) ? k.map(String) : [String(k)]))
    }
  }
  return { schema, instances }
}

/** Key tuples of a list's entries (e.g. a service's instances). */
export async function listNsoInstances(sourceId: string, keypath: string): Promise<string[][]> {
  const [r] = await nsoJsonRpc(sourceId, [{ method: 'get_list_keys', params: { path: keypath, chunk_size: 500 } }])
  const keys = (unwrap<{ keys?: unknown } | null>(r, 'the instances') ?? {}).keys
  return Array.isArray(keys) ? keys.map(k => (Array.isArray(k) ? k.map(String) : [String(k)])) : []
}

export interface NsoYangModule { name: string; namespace: string }

/** Every YANG module NSO has loaded (name + namespace), for the model explorer. */
export async function listNsoYangModules(sourceId: string): Promise<NsoYangModule[]> {
  const res = await nsoRestconf(sourceId, { method: 'GET', path: '/data/ietf-yang-library:modules-state/module?fields=name;namespace' })
  if (!res.ok) throw new Error(res.error || `NSO returned HTTP ${res.status}`)
  const body = (res.data ?? {}) as Record<string, unknown>
  const list = body['ietf-yang-library:module'] ?? body.module
  return (Array.isArray(list) ? list : [])
    .filter((m): m is NsoYangModule => !!m && typeof (m as NsoYangModule).name === 'string' && typeof (m as NsoYangModule).namespace === 'string')
    .map(m => ({ name: m.name, namespace: m.namespace }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The top-level nodes a module defines (get_schema by namespace; a bare `/` is not accepted). */
export async function getNsoModuleRoots(sourceId: string, namespace: string): Promise<NsoSchemaResult> {
  const [r] = await nsoJsonRpc(sourceId, [
    { method: 'get_schema', params: { namespace, levels: 1, insert_values: false, evaluate_when_entries: false } },
  ])
  return unwrap<NsoSchemaResult>(r, 'the module')
}

const leafrefCache = new Map<string, Promise<string[]>>()

/**
 * Values a leafref can point at, read by evaluating its target path. Used
 * only for suggestions, so any failure is an empty list.
 */
export function getNsoLeafrefValues(sourceId: string, target: string): Promise<string[]> {
  const cacheKey = `${sourceId}\n${target}`
  let p = leafrefCache.get(cacheKey)
  if (!p) {
    p = nsoJsonRpc(sourceId, [{ method: 'query', params: { xpath_expr: target, result_as: 'string' } }])
      .then(([r]) => {
        if (!r?.ok) return []
        const out: string[] = []
        const collect = (v: unknown) => {
          if (out.length >= 500) return
          if (typeof v === 'string') { if (v !== '' && !out.includes(v)) out.push(v) }
          else if (Array.isArray(v)) v.forEach(collect)
        }
        collect((r.result as { results?: unknown } | null)?.results)
        return out.sort()
      })
      .catch(() => [])
    leafrefCache.set(cacheKey, p)
    // Suggestions go stale as devices and services change.
    setTimeout(() => leafrefCache.delete(cacheKey), 60_000)
  }
  return p
}

// === Devices ===

export interface NsoDevice {
  name: string
  address: string
  port: number | null
  authgroup: string | null
  description: string | null
  /** cli, netconf, generic or snmp */
  nedType: string | null
  nedId: string | null
  /** Full ned-id as NSO keys it (`cisco-iosxr-cli-7.76:cisco-iosxr-cli-7.76`). */
  nedKey: string | null
  /** Transport for CLI NEDs (ssh or telnet). */
  cliProtocol: string | null
  adminState: string | null
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : typeof v === 'number' ? String(v) : null
}

/** Parse one entry of `tailf-ncs:devices/device`. */
export function parseNsoDevice(raw: unknown): NsoDevice | null {
  if (!raw || typeof raw !== 'object') return null
  const d = raw as Record<string, unknown>
  const name = str(d.name)
  if (!name) return null
  let nedType: string | null = null
  let nedId: string | null = null
  let nedKey: string | null = null
  let cliProtocol: string | null = null
  const deviceType = d['device-type']
  if (deviceType && typeof deviceType === 'object') {
    for (const [kind, body] of Object.entries(deviceType as Record<string, unknown>)) {
      nedType = kind
      if (body && typeof body === 'object') {
        const b = body as Record<string, unknown>
        const id = str(b['ned-id'])
        // "cisco-ios-cli-6.77:cisco-ios-cli-6.77" -> "cisco-ios-cli-6.77"
        nedId = id ? id.slice(id.indexOf(':') + 1) : null
        nedKey = id
        cliProtocol = str(b.protocol)
      }
      break
    }
  }
  const state = d.state && typeof d.state === 'object' ? (d.state as Record<string, unknown>) : {}
  const port = typeof d.port === 'number' ? d.port : Number.isFinite(Number(d.port)) && d.port != null ? Number(d.port) : null
  return {
    name,
    address: str(d.address) ?? '',
    port,
    authgroup: str(d.authgroup),
    description: str(d.description),
    nedType,
    nedId,
    nedKey,
    cliProtocol,
    adminState: str(state['admin-state']),
  }
}

const DEVICE_FIELDS = 'name;address;port;authgroup;description;device-type;state/admin-state'

/** NSO's device list (inventory fields only; never device configuration). */
export async function listNsoDevices(sourceId: string): Promise<NsoDevice[]> {
  const res = await nsoRestconf(sourceId, { method: 'GET', path: `/data/tailf-ncs:devices/device?fields=${DEVICE_FIELDS}` })
  // An empty list is 204 (or 404 on some releases).
  if (res.status === 204 || (res.status === 404 && !res.data)) return []
  if (!res.ok) throw new Error(res.error || `NSO returned HTTP ${res.status}`)
  const body = (res.data ?? {}) as Record<string, unknown>
  const list = body['tailf-ncs:device'] ?? body.device
    ?? (body['tailf-ncs:devices'] as Record<string, unknown> | undefined)?.device
  return (Array.isArray(list) ? list : [])
    .map(parseNsoDevice)
    .filter((d): d is NsoDevice => d !== null)
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Best-guess NetStacks CLI flavor for an NSO NED id; `auto` when unsure. */
export function cliFlavorForNed(nedId: string | null): CliFlavor {
  const id = (nedId ?? '').toLowerCase()
  if (id.includes('iosxr') || id.includes('ios-xr')) return 'cisco-ios-xr'
  if (id.includes('nx')) return 'cisco-nxos'
  if (id.includes('cisco-ios') || id.includes('ios-cli')) return 'cisco-ios'
  if (id.includes('junos') || id.includes('juniper')) return 'juniper'
  if (id.includes('arista') || id.includes('dcs')) return 'arista'
  if (id.includes('paloalto') || id.includes('panos')) return 'paloalto'
  if (id.includes('forti')) return 'fortinet'
  return 'auto'
}

/**
 * How a terminal should reach an NSO device. NSO's port is the NED's
 * management port, which is only a terminal port for CLI NEDs (a NETCONF
 * device's 830 is not), so everything else falls back to SSH on 22.
 */
export function terminalEndpoint(device: NsoDevice): { protocol: Protocol; port: number } {
  if (device.nedType === 'cli') {
    const protocol: Protocol = device.cliProtocol === 'telnet' ? 'telnet' : 'ssh'
    return { protocol, port: device.port ?? (protocol === 'telnet' ? 23 : 22) }
  }
  return { protocol: 'ssh', port: 22 }
}

/** RESTCONF path of one device under the `data` resource. */
export function nsoDevicePath(name: string): string {
  return `/data/tailf-ncs:devices/device=${encodeURIComponent(name)}`
}

/** Keypath of one device, for model lookups. */
export function nsoDeviceKeypath(name: string): string {
  return keypathWithKeys('/ncs:devices/device', [name])
}

/**
 * Find the NSO device behind a session: by name first, then by management
 * address, then by short name. When several tie, the first one.
 */
export function matchNsoDevice(devices: NsoDevice[], hint: { name?: string; host?: string }): NsoDevice | null {
  const m = matchDevicesForSession(devices, { name: hint.name ?? '', host: hint.host ?? '' })
  return m.best ?? m.candidates[0] ?? null
}

// === Actions ===

/**
 * Run a YANG action at a keypath (for example a device's `check-sync`).
 * `input` is the RFC 7951 object for the action's input parameters.
 */
export async function runNsoAction(
  sourceId: string,
  actionKeypath: string,
  input?: Record<string, unknown>,
  resolver?: (prefix: string) => string,
): Promise<NsoRestconfResponse> {
  const moduleOf = resolver ?? await nsoModuleResolver(sourceId)
  const path = `/data${keypathToRestconf(actionKeypath, moduleOf)}`
  return nsoRestconf(sourceId, {
    method: 'POST',
    path,
    body: input && Object.keys(input).length > 0 ? { input } : undefined,
  })
}

/** Pull readable text out of an action or dry-run result, falling back to pretty JSON. */
export function renderNsoOutput(res: NsoRestconfResponse): string {
  if (!res.ok) return res.error || `NSO returned HTTP ${res.status}`
  if (res.data === null || res.data === undefined) return res.text?.trim() || 'Done (NSO returned no output).'
  const blocks: string[] = []
  const walk = (v: unknown, label: string) => {
    if (typeof v === 'string') {
      // XML or JSON embedded in a string field is shown pretty-printed.
      const formatted = formatNsoText(v)
      if (v.includes('\n') || formatted.language !== 'plaintext') {
        const body = formatted.language === 'plaintext' ? v.trimEnd() : formatted.text
        blocks.push(label ? `# ${label}\n${body}` : body)
      }
      return
    }
    if (Array.isArray(v)) {
      v.forEach(item => {
        const name = item && typeof item === 'object' ? str((item as Record<string, unknown>).name) : null
        walk(item, name ?? label)
      })
      return
    }
    if (v && typeof v === 'object') {
      for (const [k, child] of Object.entries(v as Record<string, unknown>)) {
        walk(child, k === 'data' || k === 'diff' || k === 'result' ? label : (label || k))
      }
    }
  }
  walk(res.data, '')
  return blocks.length > 0 ? blocks.join('\n\n') : JSON.stringify(res.data, null, 2)
}

// === Data browser (Explorer) ===

/** The top-level data nodes NSO holds, like the root of NSO's web UI config editor. */
export async function listNsoDataRoots(sourceId: string): Promise<DataRoot[]> {
  const [res, prefixes] = await Promise.all([
    nsoRestconf(sourceId, { method: 'GET', path: '/data?depth=1' }),
    nsoModulePrefixes(sourceId),
  ])
  if (!res.ok) throw new Error(res.error || `NSO returned HTTP ${res.status}`)
  return dataRoots(res.data, prefixes)
}

/** One node of NSO's data: its schema one level down, with current values filled in. */
export async function getNsoNode(sourceId: string, keypath: string): Promise<NsoSchemaResult> {
  const [r] = await nsoJsonRpc(sourceId, [
    { method: 'get_schema', params: { path: keypath, levels: 1, insert_values: true, evaluate_when_entries: true } },
  ])
  if (!r?.ok && /not.found|not_found/i.test(r?.error ?? '')) throw new Error(`NSO has nothing at ${keypath}.`)
  if (!r?.ok && /invalid.path|invalid_params|Invalid parameters/i.test(r?.error ?? '')) throw new Error(`${keypath} is not a path in NSO's model. Write it as a keypath with YANG prefixes, e.g. /ncs:devices/device{name}.`)
  return unwrap<NsoSchemaResult>(r, 'this node')
}

/** One page of a list's entries, with the given leaves as columns (keys first). */
export async function queryNsoList(
  sourceId: string, keypath: string, columns: string[], offset = 1, chunk = 100,
): Promise<{ rows: string[][]; total: number | null }> {
  const [r] = await nsoJsonRpc(sourceId, [{ method: 'query', params: {
    path: keypath, selection: columns, chunk_size: chunk, initial_offset: offset, result_as: 'string', include_total: true,
  } }])
  const res = unwrap<{ results?: unknown; total_number_of_results?: unknown } | null>(r, 'the list entries') ?? {}
  const rows = Array.isArray(res.results)
    ? res.results.map(row => (Array.isArray(row) ? row.map(v => (v === null || v === undefined ? '' : String(v))) : [String(row)]))
    : []
  return { rows, total: typeof res.total_number_of_results === 'number' ? res.total_number_of_results : null }
}

export type NsoShowFormat = 'cli' | 'xml' | 'json'

/** NSO's configuration below a keypath, as CLI text, XML, or (pretty-printed) JSON. Empty when there is none. */
export async function showNsoConfig(sourceId: string, keypath: string, format: NsoShowFormat): Promise<string> {
  const [r] = await nsoJsonRpc(sourceId, [{ method: 'show_config', params: { path: keypath, result_as: format } }])
  const res = unwrap<{ config?: unknown; data?: unknown } | null>(r, 'the configuration') ?? {}
  if (format === 'json') {
    const data = res.data
    return data && typeof data === 'object' && Object.keys(data).length ? JSON.stringify(data, null, 2) : ''
  }
  return typeof res.config === 'string' ? res.config : ''
}

// === Service overlay ===

/**
 * A device's configuration, or one section of it, with NSO's service metadata
 * (backpointers and refcounts). `section` is a RESTCONF path below the
 * device's `config`, e.g. `junos:configuration/interfaces`.
 */
export async function getNsoDeviceConfigMeta(sourceId: string, device: string, section?: string): Promise<unknown> {
  const res = await nsoRestconf(sourceId, { method: 'GET', path: `${nsoDevicePath(device)}/config${section ? `/${section}` : ''}?with-service-meta-data=true` })
  if (!res.ok) throw new Error(res.error || `NSO returned HTTP ${res.status}`)
  return res.data
}

export interface NsoConfigSection {
  /** The first word of its Set lines. */
  label: string
  /** RESTCONF path below the device's `config`. */
  restconf: string
  /** Set-path prefix of the section's parent (for a section read on its own). */
  base: string[]
}

/**
 * The top-level sections of a device's configuration, read from NSO. When
 * the NED puts everything under one root (Junos `configuration`), the
 * sections are that root's children.
 */
export async function listNsoDeviceConfigSections(sourceId: string, device: string): Promise<NsoConfigSection[]> {
  const top = await nsoRestconf(sourceId, { method: 'GET', path: `${nsoDevicePath(device)}/config?depth=1` })
  if (!top.ok) throw new Error(top.error || `NSO returned HTTP ${top.status}`)
  const unwrap = (d: unknown) => {
    const o = (d ?? {}) as Record<string, unknown>
    const k = Object.keys(o)
    return k.length === 1 && o[k[0]] && typeof o[k[0]] === 'object' && !Array.isArray(o[k[0]]) ? (o[k[0]] as Record<string, unknown>) : o
  }
  const keys = Object.keys(unwrap(top.data)).filter(k => !k.startsWith('@'))
  const localName = (k: string) => k.slice(k.indexOf(':') + 1)
  if (keys.length === 1) {
    const root = keys[0]
    const inner = await nsoRestconf(sourceId, { method: 'GET', path: `${nsoDevicePath(device)}/config/${root}?depth=1` })
    if (inner.ok) {
      const kids = Object.keys(unwrap(inner.data)).filter(k => !k.startsWith('@'))
      if (kids.length > 0) return kids.map(k => ({ label: localName(k), restconf: `${root}/${k}`, base: [localName(root)] }))
    }
  }
  return keys.map(k => ({ label: localName(k), restconf: k, base: [] }))
}
