// Cisco NSO integration client (user-side, standalone mode).
//
// The agent makes every call to NSO by source id, using the URL and
// username/password on the source's API Resource, so the password never
// reaches the webview. RESTCONF carries data and edits; JSON-RPC carries the
// compiled YANG model the service forms are built from.
import { getClient, getCurrentMode } from './client'
import { sharedAsync } from '../lib/inflight'
import {
  keypathToRestconf, keypathWithKeys, prefixResolver,
  type NsoSchemaResult,
} from '../lib/nsoSchema'
import type { CliFlavor, Protocol } from './sessions'

export interface NsoSource {
  id: string
  name: string
  api_resource_id: string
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

export async function createNsoSource(name: string, api_resource_id: string): Promise<NsoSource> {
  if (getCurrentMode() === 'enterprise') throw new Error(NOT_IN_ENTERPRISE)
  try {
    const { data } = await getClient().http.post('/nso-sources', { name, api_resource_id })
    return data
  } catch (err) {
    throw apiError(err, 'Failed to create NSO source')
  }
}

export async function updateNsoSource(id: string, update: { name?: string; api_resource_id?: string }): Promise<NsoSource> {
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

const prefixMaps = new Map<string, Promise<(prefix: string) => string>>()

/** prefix -> module name lookup for one NSO source (cached for the app run). */
export function nsoModuleResolver(sourceId: string): Promise<(prefix: string) => string> {
  let p = prefixMaps.get(sourceId)
  if (!p) {
    p = nsoJsonRpc(sourceId, [{ method: 'get_module_prefix_map' }])
      .then(([r]) => prefixResolver(unwrap<Record<string, string>>(r, 'the module list')))
    p.catch(() => prefixMaps.delete(sourceId))
    prefixMaps.set(sourceId, p)
  }
  return p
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

/** Find the NSO device behind a session: by name first, then by management address. */
export function matchNsoDevice(devices: NsoDevice[], hint: { name?: string; host?: string }): NsoDevice | null {
  const name = hint.name?.trim().toLowerCase()
  const host = hint.host?.trim().toLowerCase()
  const short = (s: string) => s.split('.')[0]
  return (name ? devices.find(d => d.name.toLowerCase() === name) : undefined)
    ?? (host ? devices.find(d => d.address.toLowerCase() === host || d.name.toLowerCase() === host) : undefined)
    ?? (name ? devices.find(d => short(d.name.toLowerCase()) === short(name)) : undefined)
    ?? null
}

// === Actions ===

/**
 * Run a YANG action at a keypath (for example a device's `check-sync`).
 * `input` is the RFC 7951 object for the action's input parameters.
 */
export async function runNsoAction(sourceId: string, actionKeypath: string, input?: Record<string, unknown>): Promise<NsoRestconfResponse> {
  const moduleOf = await nsoModuleResolver(sourceId)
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
      if (v.includes('\n')) blocks.push(label ? `# ${label}\n${v.trimEnd()}` : v.trimEnd())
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
