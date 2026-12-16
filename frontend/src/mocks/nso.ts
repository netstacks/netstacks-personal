/**
 * Mock Cisco NSO for `npm run dev:mock` (UI review and screenshots).
 *
 * Two servers ("Lab", "Prod"), ~1200 devices across IOS-XR, Junos and Arista
 * NEDs, synthetic configurations (documentation addresses only, no real
 * hosts or secrets) rendered the way NSO returns them for `show_config`
 * (J-style CLI, XML, JSON), and the scrubbed schema captures from
 * lib/__tests__/fixtures/nso for live-status, RPCs and device actions.
 */
import { http, HttpResponse, delay } from 'msw'
import type { NsoSource } from '../api/nso'
import { parseKeypath } from '../lib/nsoSchema'
import xrDevice from '../lib/__tests__/fixtures/nso/xr-device.json'
import xrLive from '../lib/__tests__/fixtures/nso/xr-live-status.json'
import aristaLive from '../lib/__tests__/fixtures/nso/arista-live-status.json'
import junosLive from '../lib/__tests__/fixtures/nso/junos-live-status.json'
import xrRpc from '../lib/__tests__/fixtures/nso/xr-rpc.json'
import junosRpc from '../lib/__tests__/fixtures/nso/junos-rpc-levels2.json'
import junosRpcSoftware from '../lib/__tests__/fixtures/nso/junos-rpc-get-software-information.json'
import xrNedModules from '../lib/__tests__/fixtures/nso/xr-ned-modules.json'
import junosNedModules from '../lib/__tests__/fixtures/nso/junos-ned-modules.json'
import xrExec from '../lib/__tests__/fixtures/nso/xr-exec-output.json'
import aristaExec from '../lib/__tests__/fixtures/nso/arista-exec-output.json'
import junosSoftware from '../lib/__tests__/fixtures/nso/junos-software-output.json'

const API = '*/api'
const STAMP = '2026-01-01T00:00:00Z'

export const nsoSources: NsoSource[] = [
  { id: 'nso-lab', name: 'Lab', api_resource_id: 'res-nso-lab', created_at: STAMP, updated_at: STAMP },
  { id: 'nso-prod', name: 'Prod', api_resource_id: 'res-nso-prod', created_at: STAMP, updated_at: STAMP },
]

/** The API Resources the mock NSO servers point at (their base URL gives the CLI host and Web UI). */
export const nsoApiResources = [
  { id: 'res-nso-lab', name: 'NSO lab', base_url: 'https://nso-lab.example.net:8888', auth_type: 'basic', created_at: STAMP, updated_at: STAMP },
  { id: 'res-nso-prod', name: 'NSO prod', base_url: 'https://nso.example.net:8888', auth_type: 'basic', created_at: STAMP, updated_at: STAMP },
]

type Kind = 'xr' | 'junos' | 'arista'
const NED: Record<Kind, { id: string; type: 'cli' | 'netconf'; port: number; fixture: string }> = {
  xr: { id: 'cisco-iosxr-cli-7.76:cisco-iosxr-cli-7.76', type: 'cli', port: 22, fixture: 'xr-1' },
  junos: { id: 'juniper-junos-nc-4.19:juniper-junos-nc-4.19', type: 'netconf', port: 830, fixture: 'junos-1' },
  arista: { id: 'arista-dcs-cli-5.32:arista-dcs-cli-5.32', type: 'cli', port: 22, fixture: 'arista-1' },
}

interface MockDevice { name: string; kind: Kind; address: string; admin: string; description: string | null }

const SITES = ['lab01', 'lab02', 'den01', 'sea01', 'ams01', 'fra02', 'sin01', 'syd01', 'atl03', 'chi01', 'iad02', 'lhr01']
const ROLES: [string, Kind][] = [['pe', 'xr'], ['bbr', 'xr'], ['aggs', 'junos'], ['mx', 'junos'], ['leaf', 'arista'], ['spine', 'arista']]

function buildDevices(count: number, seed: number): MockDevice[] {
  const out: MockDevice[] = []
  for (let i = 0; out.length < count; i++) {
    const [role, kind] = ROLES[(i + seed) % ROLES.length]
    const site = SITES[Math.floor(i / ROLES.length) % SITES.length]
    const n = Math.floor(i / (ROLES.length * SITES.length)) + 1
    out.push({
      name: `${role}${String(n).padStart(2, '0')}-${site}.example.net`,
      kind,
      address: `10.${(seed * 40 + Math.floor(i / 250)) % 255}.${Math.floor(i / 250)}.${(i % 250) + 1}`,
      admin: i % 97 === 5 ? 'southbound-locked' : i % 61 === 7 ? 'locked' : 'unlocked',
      description: i % 9 === 0 ? `${role.toUpperCase()} at ${site.toUpperCase()} — rack ${(i % 12) + 1}` : null,
    })
  }
  // The capture devices, so their schemas line up one-to-one.
  out.unshift(
    { name: 'xr-1', kind: 'xr', address: '192.0.2.11', admin: 'unlocked', description: 'Lab IOS-XR' },
    { name: 'junos-1', kind: 'junos', address: '192.0.2.12', admin: 'unlocked', description: 'Lab MX' },
    { name: 'arista-1', kind: 'arista', address: '192.0.2.13', admin: 'unlocked', description: 'Lab leaf' },
  )
  return out
}

const devicesBySource: Record<string, MockDevice[]> = {
  'nso-lab': buildDevices(40, 0),
  'nso-prod': buildDevices(1200, 1),
}
const find = (sourceId: string, name: string) => devicesBySource[sourceId]?.find(d => d.name === name)

// --- Synthetic configuration tree -------------------------------------------

/** A YANG-ish tree: objects are containers, arrays of objects are lists (first key is the list key), arrays of strings are leaf-lists, `null` is an empty leaf. */
type Node = { [k: string]: Node | Node[] | string | string[] | null }

function junosConfig(d: MockDevice): Node {
  const ifaces: Node[] = []
  for (let i = 0; i < 24; i++) {
    ifaces.push({
      name: `et-0/0/${i}`,
      description: i % 3 === 0 ? `UPLINK | ${d.name.split('.')[0]}-to-core${(i % 4) + 1} | 100G` : `CUSTOMER | CUST-${1000 + i} | L3`,
      mtu: '9192',
      unit: [{ name: '0', family: { inet: { address: [{ name: `198.51.100.${i * 2}/31` }] } } }],
    })
  }
  return {
    configuration: {
      version: '23.4R2-S4.11',
      system: {
        'host-name': d.name.split('.')[0],
        'domain-name': 'example.net',
        'time-zone': 'UTC',
        'management-instance': null,
        'authentication-order': ['tacplus', 'password'],
        'root-authentication': { 'encrypted-password': '$6$mock$REDACTEDREDACTEDREDACTED' },
        'name-server': [{ name: '192.0.2.53', 'routing-instance': 'mgmt_junos' }, { name: '192.0.2.54', 'routing-instance': 'mgmt_junos' }],
        services: { ssh: { 'protocol-version': ['v2'], 'connection-limit': '20' }, netconf: { ssh: null } },
        syslog: { host: [{ name: '192.0.2.80', any: 'notice', 'match': '!(.*requires a license.*)' }] },
      },
      interfaces: { interface: ifaces },
      'policy-options': {
        'prefix-list': [{ name: 'MGMT', 'prefix-list-item': [{ name: '192.0.2.0/24' }, { name: '203.0.113.0/24' }] }],
        'policy-statement': [
          { name: 'EXPORT-CUSTOMER', term: [{ name: '10', from: { protocol: ['bgp', 'static'], community: ['CUST'] }, then: { accept: null } }, { name: '99', then: { reject: null } }] },
          { name: 'IMPORT-CORE', term: [{ name: '10', from: { 'route-filter': [{ address: '0.0.0.0/0', exact: null }] }, then: { 'local-preference': '200', accept: null } }] },
        ],
        community: [{ name: 'CUST', members: ['65000:100'] }],
      },
      protocols: {
        bgp: {
          group: [
            { name: 'CORE', type: 'internal', 'local-address': '192.0.2.1', neighbor: [{ name: '192.0.2.2', description: 'core1' }, { name: '192.0.2.3', description: 'core2' }] },
            { name: 'CUSTOMERS', type: 'external', export: ['EXPORT-CUSTOMER'], neighbor: Array.from({ length: 12 }, (_, i) => ({ name: `198.51.100.${i * 2 + 1}`, 'peer-as': String(64512 + i), description: `CUST-${1000 + i}` })) },
          ],
        },
        lldp: { interface: [{ name: 'all' }] },
      },
      'routing-instances': { instance: [{ name: 'mgmt_junos', description: 'Management "out of band"', 'instance-type': 'virtual-router' }] },
    },
  }
}

function xrConfig(d: MockDevice): Node {
  return {
    hostname: d.name.split('.')[0],
    domain: { name: 'example.net' },
    interface: {
      GigabitEthernet: Array.from({ length: 16 }, (_, i) => ({ id: `0/0/0/${i}`, description: `TO-${i % 2 ? 'CORE' : 'CUSTOMER'}-${i}`, ipv4: { address: { ip: `198.51.100.${i * 2}`, mask: '255.255.255.254' } }, shutdown: i % 7 === 6 ? null : undefined as unknown as null })).map(clean),
      Loopback: [{ id: '0', ipv4: { address: { ip: '192.0.2.1', mask: '255.255.255.255' } } }],
    },
    router: {
      bgp: { 'bgp-no-instance': [{ id: '65000', 'bgp-router-id': '192.0.2.1', neighbor: Array.from({ length: 8 }, (_, i) => ({ id: `198.51.100.${i * 2 + 1}`, 'remote-as': String(64600 + i), description: `peer ${i}` })) }] },
    },
    'logging': { host: [{ name: '192.0.2.80', vrf: 'MGMT' }] },
  }
}

function aristaConfig(d: MockDevice): Node {
  return {
    hostname: d.name.split('.')[0],
    transceiver: { qsfp: { 'default-mode': '4x10G' } },
    aaa: { authentication: { login: [{ name: 'default', group: 'tacacs+', local: null }] } },
    interface: { Ethernet: Array.from({ length: 32 }, (_, i) => ({ name: `${i + 1}`, description: `server-${i + 1}`, mtu: '9214', switchport: { mode: 'trunk', trunk: { 'allowed-vlan': { vlans: '100-120' } } } })) },
    vlan: Array.from({ length: 20 }, (_, i) => ({ id: String(100 + i), name: `VLAN_${100 + i}` })),
    router: { bgp: [{ as: '65100', neighbor: [{ id: '192.0.2.2', 'remote-as': '65000' }] }] },
  }
}

function clean(o: Node): Node {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Node
}

const PREFIX: Record<Kind, { json: string; ns: string }> = {
  junos: { json: 'junos', ns: 'http://xml.juniper.net/xnm/1.1/xnm' },
  xr: { json: 'tailf-ned-cisco-ios-xr', ns: 'http://tail-f.com/ned/cisco-ios-xr' },
  arista: { json: 'tailf-ned-arista-dcs', ns: 'http://tail-f.com/ned/arista-dcs' },
}

function configOf(d: MockDevice): Node {
  return d.kind === 'junos' ? junosConfig(d) : d.kind === 'xr' ? xrConfig(d) : aristaConfig(d)
}

const isList = (v: unknown): v is Node[] => Array.isArray(v) && v.length > 0 && typeof v[0] === 'object'
const quote = (s: string) => (/[\s;{}"[\]]/.test(s) || s === '' ? JSON.stringify(s) : s)

function renderJ(node: Node, depth: number): string[] {
  const pad = '    '.repeat(depth)
  const out: string[] = []
  for (const [k, v] of Object.entries(node)) {
    if (v === null) out.push(`${pad}${k};`)
    else if (typeof v === 'string') out.push(`${pad}${k} ${quote(v)};`)
    else if (isList(v)) {
      for (const entry of v) {
        const [keyName, keyVal] = Object.entries(entry)[0]
        const rest = Object.fromEntries(Object.entries(entry).slice(1)) as Node
        void keyName
        if (Object.keys(rest).length === 0) out.push(`${pad}${k} ${quote(String(keyVal))};`)
        else out.push(`${pad}${k} ${quote(String(keyVal))} {`, ...renderJ(rest, depth + 1), `${pad}}`)
      }
    } else if (Array.isArray(v)) out.push(`${pad}${k} [ ${(v as string[]).map(quote).join(' ')} ];`)
    else out.push(`${pad}${k} {`, ...renderJ(v as Node, depth + 1), `${pad}}`)
  }
  return out
}

function renderXml(node: Node, depth: number): string[] {
  const pad = '  '.repeat(depth)
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const out: string[] = []
  for (const [k, v] of Object.entries(node)) {
    if (v === null) out.push(`${pad}<${k}/>`)
    else if (typeof v === 'string') out.push(`${pad}<${k}>${esc(v)}</${k}>`)
    else if (isList(v)) for (const e of v) out.push(`${pad}<${k}>`, ...renderXml(e, depth + 1), `${pad}</${k}>`)
    else if (Array.isArray(v)) for (const s of v as string[]) out.push(`${pad}<${k}>${esc(s)}</${k}>`)
    else out.push(`${pad}<${k}>`, ...renderXml(v as Node, depth + 1), `${pad}</${k}>`)
  }
  return out
}

function toJson(node: Node): unknown {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(node)) {
    if (v === null) out[k] = [null]
    else if (isList(v)) out[k] = v.map(toJson)
    else if (typeof v === 'object' && !Array.isArray(v)) out[k] = toJson(v)
    else out[k] = v
  }
  return out
}

function showConfig(d: MockDevice, format: string): { config?: string; data?: unknown } {
  const cfg = configOf(d)
  const p = PREFIX[d.kind]
  if (format === 'json') {
    const top = Object.fromEntries(Object.entries(toJson(cfg) as Record<string, unknown>).map(([k, v]) => [`${p.json}:${k}`, v]))
    return { data: { 'tailf-ncs:devices': { device: [{ name: d.name, config: top }] } } }
  }
  if (format === 'xml') {
    const [firstKey] = Object.keys(cfg)
    const body = d.kind === 'junos'
      ? [`        <${firstKey} xmlns="${p.ns}">`, ...renderXml(cfg[firstKey] as Node, 5), `        </${firstKey}>`]
      : renderXml(cfg, 4).map((l, i) => (i === 0 ? l.replace(/^(\s*<[\w-]+)/, `$1 xmlns="${p.ns}"`) : l))
    return { config: ['<config xmlns="http://tail-f.com/ns/config/1.0">', '  <devices xmlns="http://tail-f.com/ns/ncs">', '    <device>', `      <name>${d.name}</name>`, '      <config>', ...body, '      </config>', '    </device>', '  </devices>', '</config>', ''].join('\n') }
  }
  return { config: ['devices {', `    device ${d.name} {`, '        config {', ...renderJ(cfg, 3), '        }', '    }', '}', ''].join('\n') }
}

// --- Schemas (scrubbed captures, re-keyed to the asked-for device) ----------

function rekey<T>(fixture: T, from: string, to: string): T {
  if (from === to) return fixture
  return JSON.parse(JSON.stringify(fixture).split(`{${from}}`).join(`{${to}}`)) as T
}

const varList = { kind: 'list', name: 'variable', qname: 'ncs:variable', key: ['name'], children: [
  { kind: 'key', name: 'name', qname: 'ncs:name', type: { name: 'string', primitive: true } },
  { kind: 'leaf', name: 'value', qname: 'ncs:value', type: { name: 'string', primitive: true } },
] }
/** /ncs:compliance/reports/report as NSO 6.7 models it (trimmed). */
const complianceReportSchema = { meta: { keypath: '/ncs:compliance/reports/report', prefix: 'ncs' }, data: {
  kind: 'list', name: 'report', qname: 'ncs:report', key: ['name'], info: { string: 'Compliance report definitions' }, children: [
    { kind: 'key', name: 'name', qname: 'ncs:name', type: { name: 'string', primitive: true } },
    { kind: 'container', name: 'device-check', qname: 'ncs:device-check', children: [
      { kind: 'choice', name: 'device-choice', qname: 'ncs:device-choice', cases: [
        { kind: 'case', name: 'all-devices', children: [{ kind: 'leaf', name: 'all-devices', qname: 'ncs:all-devices', type: { name: 'empty', primitive: true } }] },
        { kind: 'case', name: 'some-devices', children: [{ kind: 'leaf-list', name: 'device', qname: 'ncs:device', is_leafref: true, leafref_targets: ['/ncs:devices/device/name'], type: { name: 'string', primitive: true } }] },
      ] },
      { kind: 'leaf', name: 'current-out-of-sync', qname: 'ncs:current-out-of-sync', type: { name: 'boolean', primitive: true } },
      { kind: 'list', name: 'template', qname: 'ncs:template', key: ['name'], info: { string: 'Compliance templates to check against' }, children: [
        { kind: 'key', name: 'name', qname: 'ncs:name', is_leafref: true, leafref_targets: ['/ncs:compliance/template/name'], type: { name: 'string', primitive: true } },
        { kind: 'leaf', name: 'strict', qname: 'ncs:strict', type: { name: 'empty', primitive: true } }, varList,
      ] },
      { kind: 'list', name: 'device-template', qname: 'ncs:device-template', key: ['name'], info: { string: 'Device templates to check against' }, children: [
        { kind: 'key', name: 'name', qname: 'ncs:name', is_leafref: true, leafref_targets: ['/ncs:devices/template/name'], type: { name: 'string', primitive: true } },
        { kind: 'leaf', name: 'strict', qname: 'ncs:strict', type: { name: 'empty', primitive: true } }, varList,
      ] },
    ] },
  ],
} }

function schemaFor(sourceId: string, path: string, levels: number): unknown {
  if (path.startsWith('/ncs:compliance/reports/report')) return complianceReportSchema
  const m = /^\/ncs:devices\/device\{([^}]+)\}(.*)$/.exec(path)
  if (!m) return { meta: {}, data: { kind: 'container', children: [] } }
  const d = find(sourceId, m[1])
  if (!d) throw new Error(`badpath: ${m[1]} does not exist`)
  const fx = NED[d.kind].fixture
  const rest = m[2]
  if (rest === '') return rekey(xrDevice, 'xr-1', d.name)
  if (rest === '/live-status') return rekey(d.kind === 'xr' ? xrLive : d.kind === 'junos' ? junosLive : aristaLive, fx, d.name)
  if (rest === '/rpc') return rekey(d.kind === 'junos' ? junosRpc : xrRpc, fx, d.name)
  if (/[/:]apply-template$/.test(rest)) return { meta: { keypath: path, prefix: 'ncs' }, data: { kind: 'action', name: 'apply-template', qname: 'ncs:apply-template', children: [
    { kind: 'leaf', name: 'template-name', qname: 'ncs:template-name', is_action_input: true, mandatory: true, is_leafref: true, leafref_targets: ['/ncs:devices/template/name'], type: { name: 'string', primitive: true } },
    { kind: 'list', name: 'variable', qname: 'ncs:variable', is_action_input: true, key: ['name'], info: { string: 'Variables to use in the template' }, children: [
      { kind: 'key', name: 'name', qname: 'ncs:name', is_action_input: true, type: { name: 'string', primitive: true } },
      { kind: 'leaf', name: 'value', qname: 'ncs:value', is_action_input: true, type: { name: 'string', primitive: true } },
    ] },
    { kind: 'leaf', name: 'apply-template-result', qname: 'ncs:result', is_action_output: true, type: { name: 'string', primitive: true } },
  ] } }
  if (rest.includes('get-software-information')) return rekey(junosRpcSoftware, 'junos-1', d.name)
  void levels
  return { meta: { keypath: path }, data: { kind: 'action', name: rest.split('/').pop()?.split(':').pop(), children: [] } }
}

const SERVICE_POINTS = [
  { path: '/l3vpn:vpn/l3vpn', keys: ['name'], description: 'Layer-3 VPN' },
  { path: '/srv-interfaces:interfaces/interface', keys: ['device', 'name'], description: 'Managed interface' },
  { path: '/rfs-bgp:bgp/peer', keys: ['device', 'address'], description: 'BGP peering' },
]
const MODULES = ['ietf-interfaces', 'ietf-yang-library', 'junos', 'l3vpn', 'rfs-aaa', 'rfs-bgp', 'rfs-infra', 'srv-interfaces', 'tailf-ncs', 'tailf-ned-arista-dcs', 'tailf-ned-cisco-ios-xr']
  .map(name => ({ name, namespace: `http://example.net/ns/${name}` }))

/** get-modifications' model: its output formats and the reverse option, as NSO 6.7 describes them. */
const MODS_ACTION_SCHEMA = { meta: {}, data: { kind: 'action', name: 'get-modifications', children: [
  { kind: 'leaf', name: 'outformat', is_action_input: true },
  { kind: 'choice', name: 'c-direction', is_action_input: true, cases: [{ kind: 'case', name: 'reverse', children: [{ kind: 'leaf', name: 'reverse', is_action_input: true }] }] },
  { kind: 'choice', name: 'outformat', is_action_output: true, cases: ['case-xml', 'case-cli', 'case-cli-c'].map(name => ({ kind: 'case', name })) },
] } }

/** A service list schema in NSO's get_schema shape (prefix = the service module's). */
function serviceSchema(path: string): unknown {
  const name = path.split('/').pop()!.split(':').pop()!
  const pfx = path.split('/')[1].split(':')[0]
  const q = (n: string) => `${pfx}:${n}`
  return {
    meta: { keypath: path, prefix: pfx, namespace: `http://example.net/ns/${pfx}`, types: [
      { [q('topology-type')]: [{ name: q('topology-type') }, { enumeration: [{ label: 'hub-spoke' }, { label: 'full-mesh' }] }] },
    ] },
    data: {
      kind: 'list', name, qname: q(name), key: ['name'], info: { string: `${name} service` },
      children: [
        { kind: 'key', name: 'name', qname: q('name'), type: { name: 'string', primitive: true }, info: { string: 'Instance name' } },
        { kind: 'leaf', name: 'customer', qname: q('customer'), mandatory: true, type: { name: 'string', primitive: true }, info: { string: 'Customer the service belongs to' } },
        { kind: 'leaf', name: 'topology', qname: q('topology'), default: 'full-mesh', type: { name: q('topology-type') } },
        { kind: 'leaf', name: 'vlan-id', qname: q('vlan-id'), type: { name: 'uint16', primitive: true } },
        { kind: 'leaf', name: 'enabled', qname: q('enabled'), type: { name: 'boolean', primitive: true } },
        { kind: 'leaf-list', name: 'tags', qname: q('tags'), type: { name: 'string', primitive: true } },
        { kind: 'action', name: 're-deploy', qname: 'ncs:re-deploy', info: { string: 'Run the service code again' } },
        { kind: 'action', name: 'check-sync', qname: 'ncs:check-sync', info: { string: 'Check that the devices match the service' } },
        { kind: 'action', name: 'get-modifications', qname: 'ncs:get-modifications', info: { string: 'Get the data this service created' } },
        { kind: 'container', name: 'modified', qname: 'ncs:modified', config: false, children: [{ kind: 'leaf-list', name: 'devices' }] },
        { kind: 'list', name: 'endpoint', qname: q('endpoint'), key: ['id'], children: [
          { kind: 'key', name: 'id', qname: q('id'), type: { name: 'string', primitive: true } },
          { kind: 'leaf', name: 'device', qname: q('device'), mandatory: true, is_leafref: true, leafref_target: '/ncs:devices/ncs:device/ncs:name', type: { name: 'leafref' } },
          { kind: 'leaf', name: 'interface', qname: q('interface'), type: { name: 'string', primitive: true } },
          { kind: 'leaf', name: 'ip-address', qname: q('ip-address'), type: { name: 'string', primitive: true } },
        ] },
      ],
    },
  }
}

// === Explorer: a small data tree served the way NSO's web UI reads it ===

/** module -> { prefix, top-level nodes }. Only what the Explorer needs to look real. */
const OPER = new Set(['state', 'oper-status', 'last-connect', 'commit-queue'])
function dataTree(sourceId: string): Record<string, { module: string; node: Node }> {
  const devs = devicesBySource[sourceId] ?? []
  const l3vpn = Array.from({ length: 42 }, (_, i) => ({ name: `acme-${String(i + 1).padStart(3, '0')}`, customer: i % 3 ? 'ACME Corp' : 'Globex', topology: i % 2 ? 'hub-spoke' : 'full-mesh', 'vlan-id': String(100 + i) })) as Node[]
  return {
    'ncs:devices': { module: 'tailf-ncs', node: {
      'global-settings': { 'connect-timeout': '20', 'read-timeout': '20', 'write-timeout': '20', 'trace': 'pretty', 'ssh-keep-alive': { interval: '20', count: '3' } },
      authgroups: { group: [
        { name: 'default', 'default-map': { 'remote-name': 'netops', 'remote-password': '$9$EXAMPLEONLYnotarealhash=' } },
        { name: 'lab', 'default-map': { 'remote-name': 'lab', 'remote-password': '$9$EXAMPLEONLYlabhash=' } },
      ] },
      template: [
        { name: 'ntp-baseline', 'ned-id': [{ id: 'cisco-iosxr-cli-7.52', config: { ntp: { server: [{ address: '{$NTP_SERVER}', prefer: null }], source: '{$SOURCE_IF}' } } }] },
        { name: 'snmp-readonly', 'ned-id': [{ id: 'cisco-iosxr-cli-7.52', config: { snmp: { community: [{ name: '{$COMMUNITY}', ro: null }], location: '{$SITE} {$RACK}' } } }] },
        { name: 'banner-standard', 'ned-id': [{ id: 'cisco-iosxr-cli-7.52', config: { banner: { motd: 'Authorized access only' } } }] },
      ] as Node[],
      'device-group': { group: [{ name: 'core', 'device-name': devs.slice(0, 6).map(d => d.name) }, { name: 'edge', 'device-name': devs.slice(6, 12).map(d => d.name) }] },
      device: devs.map(d => ({
        name: d.name, address: d.address, port: String(NED[d.kind].port), authgroup: 'default',
        ...(d.description ? { description: d.description } : {}),
        'device-type': { [NED[d.kind].type]: { 'ned-id': NED[d.kind].id } },
        state: { 'admin-state': d.admin, 'oper-status': 'up', 'last-connect': STAMP },
        config: {},
      })) as Node[],
    } },
    'ncs:compliance': { module: 'tailf-ncs', node: {
      template: [{ name: 'aaa-golden', 'ned-id': [{ id: 'juniper-junos-nc-4.19', config: { system: { 'authentication-order': ['tacplus', 'password'], 'tacplus-server': [{ name: '{$TACACS_SERVER}', secret: '{$TACACS_KEY}' }] } } }] }] as Node[],
      reports: { report: [{ name: 'weekly-ntp', 'device-check': { 'all-devices': null, 'device-template': [{ name: 'ntp-baseline', variable: [{ name: 'NTP_SERVER', value: '192.0.2.123' }, { name: 'SOURCE_IF', value: 'Loopback0' }] }] } }] as Node[] },
    } },
    'ncs:services': { module: 'tailf-ncs', node: { 'global-settings': { 'service-callback-timeout': '180' } } },
    'ncs:packages': { module: 'tailf-ncs', node: { package: ['l3vpn', 'rfs-bgp', 'srv-interfaces', 'cisco-iosxr-cli', 'juniper-junos-nc'].map(n => ({ name: n, 'package-version': '1.0.0', 'oper-status': 'up' })) as Node[] } },
    'l3vpn:vpn': { module: 'l3vpn', node: { l3vpn } },
    'aaa:aaa': { module: 'tailf-aaa', node: { authentication: { users: { user: [{ name: 'admin', uid: '1000', gid: '100', homedir: '/var/ncs/homes/admin' }] } } } },
  }
}
const KEY_OF = (entry: Node) => Object.keys(entry)[0]

/** Walk a keypath through the mock tree: the node, its YANG name, and whether it is a list (no keys given). */
function walk(sourceId: string, keypath: string): { node: Node | Node[] | string | string[] | null; name: string; qname: string; list: boolean } | null {
  const segs = parseKeypath(keypath)
  if (segs.length === 0) return null
  const top = dataTree(sourceId)[`${segs[0].prefix}:${segs[0].name}`]
  if (!top) return null
  const prefix = segs[0].prefix as string
  let cur: Node | Node[] | string | string[] | null = top.node
  let list = false
  for (let i = 1; i < segs.length; i++) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return null
    cur = (cur as Node)[segs[i].name] ?? null
    if (cur === null) return null
    list = isList(cur)
    if (list && segs[i].keys) {
      const k = segs[i].keys!.join(' ')
      cur = (cur as Node[]).find(e => String(e[KEY_OF(e)]) === k) ?? null
      if (!cur) return null
      list = false
    }
  }
  const last = segs[segs.length - 1]
  return { node: cur, name: last.name, qname: `${prefix}:${last.name}`, list }
}

function schemaNodes(sample: Node, prefix: string, keyName?: string): unknown[] {
  return Object.entries(sample).map(([k, v]) => {
    const base = { name: k, qname: `${prefix}:${k}`, ...(OPER.has(k) ? { config: false } : {}) }
    if (k === keyName) return { kind: 'key', ...base, value: v, type: { name: 'string', primitive: true } }
    if (v === null || typeof v === 'string') return { kind: 'leaf', ...base, ...(v !== null ? { value: v } : {}), type: { name: 'string', primitive: true } }
    if (isList(v)) return { kind: 'list', ...base, key: [KEY_OF(v[0])] }
    if (Array.isArray(v)) return { kind: 'leaf-list', ...base, value: v }
    return { kind: 'container', ...base, exists: true }
  })
}

function browseSchema(sourceId: string, keypath: string): unknown {
  const hit = walk(sourceId, keypath)
  if (!hit) throw new Error('Data not found')
  const prefix = hit.qname.split(':')[0]
  if (hit.list) {
    const entries = hit.node as Node[]
    const key = KEY_OF(entries[0])
    const sample = Object.fromEntries(Object.entries(entries[0]).map(([k, v]) => [k, typeof v === 'string' ? null : v])) as Node
    return { meta: { keypath, prefix }, data: { kind: 'list', name: hit.name, qname: hit.qname, key: [key], children: schemaNodes(sample, prefix, key) } }
  }
  const isEntry = /\}$/.test(keypath)
  const node = hit.node as Node
  return { meta: { keypath, prefix }, data: {
    kind: isEntry ? 'list' : 'container', name: hit.name, qname: hit.qname,
    ...(isEntry ? { key: [KEY_OF(node)] } : {}),
    children: [
      ...schemaNodes(node, prefix, isEntry ? KEY_OF(node) : undefined),
      ...(hit.name === 'device' ? [{ kind: 'action', name: 'check-sync', qname: 'ncs:check-sync', info: { string: 'Check if the NSO copy of the device configuration is in sync' } }] : []),
      ...(hit.name === 'devices' ? [{ kind: 'action', name: 'check-sync', qname: 'ncs:check-sync', info: { string: 'Check if all devices are in sync' } }] : []),
    ],
  } }
}

function queryList(sourceId: string, p: Record<string, unknown>): unknown {
  const hit = walk(sourceId, String(p.path))
  if (!hit || !hit.list) return { results: [], total_number_of_results: 0 }
  const sel = (p.selection as string[] | undefined) ?? ['name']
  const all = (hit.node as Node[]).map(e => sel.map(col => {
    let v: unknown = e
    for (const part of col.split('/')) v = v && typeof v === 'object' ? (v as Node)[part] : undefined
    return typeof v === 'string' ? v : ''
  }))
  const from = Number(p.initial_offset ?? 1) - 1
  const n = Number(p.chunk_size ?? 100)
  return { current_position: from + 1, total_number_of_results: all.length, number_of_results: Math.min(n, all.length - from), results: all.slice(from, from + n) }
}

function showConfigAt(sourceId: string, keypath: string, format: string): { config?: string; data?: unknown } {
  const hit = walk(sourceId, keypath)
  if (!hit) throw new Error('Data not found')
  const strip = (n: unknown): unknown => {
    if (Array.isArray(n)) return n.map(strip)
    if (n && typeof n === 'object') return Object.fromEntries(Object.entries(n as Node).filter(([k]) => !OPER.has(k)).map(([k, v]) => [k, strip(v)]))
    return n
  }
  const body = { [hit.name]: strip(hit.node) } as Node
  const top = parseKeypath(keypath)[0]
  const module = dataTree(sourceId)[`${top.prefix}:${top.name}`].module
  if (format === 'json') return { data: { [`${module}:${hit.name}`]: (toJson(body) as Record<string, unknown>)[hit.name] } }
  // One line, as NSO may send it: the Explorer formats it.
  if (format === 'xml') return { config: `<config xmlns="http://tail-f.com/ns/config/1.0">${renderXml(body, 0).map(l => l.trim()).join('')}</config>` }
  return { config: [...renderJ(body, 0), ''].join('\n') }
}

/** An instance-identifier in NSO's CLI keypath form: /l3vpn:vpn/l3vpn[name='x'] → /l3vpn:vpn/l3vpn{x}. */
function cliKeypath(id: string): string {
  return id.replace(/(?:\[[^=\]]+='([^']*)'\])+/g, m => `{${[...m.matchAll(/='([^']*)'/g)].map(x => (/\s/.test(x[1]) ? `"${x[1]}"` : x[1])).join(' ')}}`)
}

/** The services configuring a device (NSO's service-list), as instance-identifiers. */
function servicesOn(device: string): string[] {
  if (device !== 'xr-1' && device !== 'junos-1' && !device.startsWith('pe01')) return []
  return [
    ...Array.from({ length: 5 }, (_, i) => `/l3vpn:vpn/l3vpn[name='acme-00${i + 1}']`),
    `/srv-interfaces:interfaces/interface[device='${device}'][name='uplinks']`,
    `/rfs-bgp:bgp/peer[id='${device}-core']`,
  ]
}

/**
 * NSO's FASTMAP metadata on a config tree, the way RESTCONF reports it with
 * `with-service-meta-data`: list entries get backpointers to the services
 * that created them, spread over the given services (some entries unowned,
 * some shared).
 */
function annotate(node: unknown, services: string[], depth = 0, seed = { n: 0 }): unknown {
  if (Array.isArray(node)) {
    return node.map(e => {
      if (!e || typeof e !== 'object') return e
      const out = annotate(e, services, depth + 1, seed) as Record<string, unknown>
      const n = seed.n++
      if (services.length && depth >= 1 && n % 4 !== 3) {
        const owners = [services[n % services.length], ...(n % 9 === 0 ? [services[(n + 1) % services.length]] : [])]
        out['@'] = { 'tailf_netconf:refcount': owners.length, 'tailf_netconf:backpointer': `[ ${owners.map(cliKeypath).join(' ')} ]` }
      }
      return out
    })
  }
  if (node && typeof node === 'object') {
    return Object.fromEntries(Object.entries(node as Record<string, unknown>).map(([k, v]) => [k, annotate(v, services, depth + 1, seed)]))
  }
  return node
}

type Call = { method: string; params?: Record<string, unknown> }

function jsonrpc(sourceId: string, call: Call): { ok: boolean; result: unknown; error: string | null } {
  const p = call.params ?? {}
  try {
    switch (call.method) {
      case 'get_module_prefix_map':
        // NSO keys this map by module name.
        return ok({ 'tailf-ncs': 'ncs', 'tailf-ned-cisco-ios-xr-stats': 'cisco-ios-xr-stats', 'tailf-ned-arista-dcs-stats': 'arista-dcs-stats', 'junos-rpc': 'jrpc', l3vpn: 'l3vpn', 'tailf-aaa': 'aaa' })
      case 'get_schema':
        if (p.insert_values) return ok(browseSchema(sourceId, String(p.path)))
        if (p.namespace) return ok({ meta: {}, data: { kind: 'module', children: [{ kind: 'container', name: 'settings', qname: 'x:settings', children: [] }, { kind: 'list', name: 'entry', qname: 'x:entry', key: ['name'], children: [] }] } })
        if (String(p.path).endsWith('/get-modifications')) return ok(MODS_ACTION_SCHEMA)
        if (/\/(re-deploy|check-sync)$/.test(String(p.path)) && SERVICE_POINTS.some(sp => String(p.path).startsWith(sp.path))) return ok({ meta: {}, data: { kind: 'action', children: [] } })
        if (SERVICE_POINTS.some(sp => String(p.path).startsWith(sp.path))) return ok(serviceSchema(SERVICE_POINTS.find(sp => String(p.path).startsWith(sp.path))!.path))
        return ok(schemaFor(sourceId, String(p.path), Number(p.levels ?? 1)))
      case 'show_config': {
        if (!/device\{[^}]+\}\/config/.test(String(p.path)) && !/device\{[^}]+\}$/.test(String(p.path))) return ok(showConfigAt(sourceId, String(p.path), String(p.result_as ?? 'cli')))
        const m = /device\{([^}]+)\}/.exec(String(p.path))
        const d = m && find(sourceId, m[1])
        if (!d) return { ok: false, result: null, error: 'badpath' }
        return ok(showConfig(d, String(p.result_as ?? 'cli')))
      }
      case 'get_service_points':
        return ok(SERVICE_POINTS)
      case 'get_list_keys':
        return ok({ keys: Array.from({ length: String(p.path).includes('l3vpn') ? 42 : 7 }, (_, i) => [`acme-${String(i + 1).padStart(3, '0')}`]) })
      case 'query':
        if (p.path) return ok(queryList(sourceId, p))
        if (typeof p.xpath_expr === 'string' && !p.xpath_expr.includes('[')) {
          // A leafref target such as /ncs:devices/template/name: the key of each entry.
          const leafName = p.xpath_expr.split('/').pop()!.split(':').pop()!
          const list = walk(sourceId, p.xpath_expr.replace(/\/[^/]+$/, ''))
          if (list?.list) return ok({ results: (list.node as Node[]).map(e => [String(e[leafName] ?? '')]) })
        }
        return ok({ results: String(p.xpath_expr).includes('device') ? (devicesBySource[sourceId] ?? []).slice(0, 200).map(d => [d.name]) : [] })
      default:
        return { ok: false, result: null, error: `mock: ${call.method} not handled` }
    }
  } catch (e) {
    return { ok: false, result: null, error: (e as Error).message }
  }
}
const ok = (result: unknown) => ({ ok: true, result, error: null })

type Rc = { method: string; path: string; body?: unknown }

// get-modifications output, shaped like NSO 6.7 (values invented).
const MODS_CLI_C = [
  'devices device xr-1', ' config', '  interface GigabitEthernet0/0/0/1', '   description "CUST acme"', '   vrf acme',
  '   ipv4 address 198.51.100.1 255.255.255.254', '  exit', '  router bgp 65000', '   vrf acme', '    rd 65000:101',
  '    address-family ipv4 unicast', '     redistribute connected', '    exit', '   exit', '  exit', ' !', '!',
  'devices device junos-1', ' config', '  configuration interfaces interface et-0/0/3', '   unit 0', '    family inet address 198.51.100.3/31',
  '   !', '  !', '  configuration routing-instances instance acme', '   instance-type vrf', '   route-distinguisher 65000:101',
  '   interface et-0/0/3.0', '  !', '  configuration policy-options community acme-rt members [ target:65000:101 ]', ' !', '!',
  'services rfs-vrf acme-pe1', ' device xr-1', '!',
].join('\n')
const MODS_CLI_C_REVERSE = [
  'devices device xr-1', ' config', '  no interface GigabitEthernet0/0/0/1', '  router bgp 65000', '   no vrf acme', '  exit', ' !', '!',
  'devices device junos-1', ' config', '  no configuration routing-instances instance acme', '  no configuration policy-options community acme-rt', ' !', '!',
].join('\n')
const MODS_CLI = [
  'devices {', '    device xr-1 {', '        config {', '+           interface GigabitEthernet0/0/0/1 {', '+               description "CUST acme";',
  '+               vrf acme;', '+           }', '        }', '    }', '    device junos-1 {', '        config {', '            configuration {',
  '+               routing-instances {', '+                   instance acme {', '+                       instance-type vrf;', '+                   }', '+               }',
  '            }', '        }', '    }', '}',
].join('\n')
const MODS_XML = '<devices xmlns="http://tail-f.com/ns/ncs"><device><name>xr-1</name><config><interface xmlns="http://tail-f.com/ned/cisco-ios-xr"><GigabitEthernet><id>0/0/0/1</id><description>CUST acme</description></GigabitEthernet></interface></config></device></devices>'
const rc = (status: number, data: unknown, error: string | null = null) =>
  ({ ok: status < 400, status, data, text: null, error, dry_run: false, dry_run_confirmed: false })

function restconf(sourceId: string, req: Rc) {
  const path = req.path
  if (path.startsWith('/data/tailf-ncs:devices/device?fields=')) {
    return rc(200, {
      'tailf-ncs:device': (devicesBySource[sourceId] ?? []).map(d => ({
        name: d.name, address: d.address, port: NED[d.kind].port, authgroup: 'default', description: d.description ?? undefined,
        'device-type': { [NED[d.kind].type]: { 'ned-id': NED[d.kind].id } },
        state: { 'admin-state': d.admin },
      })),
    })
  }
  if (path.startsWith('/data/tailf-ncs:devices/ned-ids/ned-id=')) {
    return rc(200, path.includes('junos') ? junosNedModules : path.includes('iosxr') ? xrNedModules : { 'tailf-ncs:module': [{ name: 'tailf-ned-arista-dcs-stats', namespace: 'http://tail-f.com/ned/arista-dcs-stats' }] })
  }
  if (path === '/data?depth=1') {
    return rc(200, { 'ietf-restconf:data': Object.fromEntries(Object.entries(dataTree(sourceId)).map(([k, v]) => [`${v.module}:${k.split(':')[1]}`, {}])) })
  }
  if (path.startsWith('/data/ietf-yang-library:modules-state/module')) return rc(200, { 'ietf-yang-library:module': MODULES })
  if (path.includes('?fields=service-list')) {
    const dev = /device=([^/?]+)/.exec(path)?.[1]
    const list = dev ? servicesOn(decodeURIComponent(dev)) : []
    return list.length ? rc(200, { 'tailf-ncs:device': [{ 'service-list': list }] }) : rc(204, null)
  }
  // Device config with service metadata (backpointers), or one section of it, or its sections.
  const cfgM = /^\/data\/tailf-ncs:devices\/device=([^/?]+)\/config(\/[^?]*)?\?(.*)$/.exec(path)
  if (cfgM && req.method === 'GET') {
    const d = find(sourceId, decodeURIComponent(cfgM[1]))
    if (!d) return rc(404, null, 'mock: no such device')
    const top = Object.fromEntries(Object.entries(toJson(configOf(d)) as Record<string, unknown>).map(([k, v]) => [`${PREFIX[d.kind].json}:${k}`, v]))
    const section = cfgM[2]?.slice(1)
    if (cfgM[3].includes('depth=1')) {
      const shallow = (o: Record<string, unknown>) => Object.fromEntries(Object.keys(o).map(k => [k, {}]))
      if (!section) return rc(200, { 'tailf-ncs:config': shallow(top) })
      const [root, child] = section.split('/')
      const node = (child ? (top[root] as Record<string, unknown>)?.[child] : top[root]) as Record<string, unknown> | undefined
      return node && typeof node === 'object' ? rc(200, { [section.split('/').pop()!]: shallow(node) }) : rc(404, null)
    }
    if (cfgM[3].includes('with-service-meta-data')) {
      const annotated = annotate(top, servicesOn(d.name))
      if (!section) return rc(200, { 'tailf-ncs:config': annotated })
      const parts = section.split('/')
      let node: unknown = annotated
      for (const part of parts) node = (node as Record<string, unknown>)?.[part.includes(':') && parts.indexOf(part) > 0 ? part.split(':')[1] : part]
      return node === undefined ? rc(404, null) : rc(200, { [parts[parts.length - 1]]: node })
    }
  }
  // get-modifications on a service instance, in the format asked for.
  if (req.method === 'POST' && path.endsWith('/get-modifications')) {
    const input = ((req.body as { input?: { outformat?: string; reverse?: unknown } } | undefined)?.input) ?? {}
    const fmt = input.outformat ?? 'cli'
    const prefix = path.split('/')[2]?.split(':')[0] ?? 'svc'
    const data = fmt === 'cli-c' ? (input.reverse ? MODS_CLI_C_REVERSE : MODS_CLI_C) : fmt === 'xml' ? MODS_XML : MODS_CLI
    return rc(200, { [`${prefix}:output`]: { [fmt === 'xml' ? 'result-xml' : fmt]: { 'local-node': { data } } } })
  }
  // A pasted transaction (Transaction section): dry-run or commit at /data.
  if (['PATCH', 'PUT', 'POST'].includes(req.method) && (path === '/data' || path.startsWith('/data/tailf-ncs:devices'))) {
    if ((req as Rc & { dry_run?: string }).dry_run) {
      return { ...rc(200, { 'dry-run-result': { native: { device: [{ name: 'xr-1', data: 'interface Loopback100\n description mock transaction\n!' }] } } }), dry_run_confirmed: true }
    }
    return rc(204, null)
  }
  // Service instances (config) and their dry-runs/commits.
  const sp = SERVICE_POINTS.find(x => path.startsWith(`/data/${x.path.split('/')[1]}`))
  if (sp) {
    const dryRun = (req as Rc & { dry_run?: string }).dry_run
    if (dryRun) {
      return { ...rc(200, { 'dry-run-result': { native: { device: [{ name: 'xr-1', data: 'interface GigabitEthernet0/0/0/1\n description CUST acme\n ipv4 address 198.51.100.1 255.255.255.254\n!\nrouter bgp 65000\n vrf acme\n  rd 65000:101\n!' }, { name: 'junos-1', data: 'set routing-instances acme instance-type vrf\nset routing-instances acme route-distinguisher 65000:101' }] } } }), dry_run_confirmed: true }
    }
    if (req.method === 'GET') {
      const key = decodeURIComponent(/=([^/?]+)/.exec(path)?.[1] ?? 'acme-001')
      const name = sp.path.split('/').pop()!
      return rc(200, { [`${sp.path.split('/')[1].split(':')[0]}:${name}`]: [{ name: key, customer: 'ACME Corp', topology: 'hub-spoke', 'vlan-id': 101, enabled: true, tags: ['gold', 'emea'], endpoint: [{ id: 'pe1', device: 'xr-1', interface: 'GigabitEthernet0/0/0/1', 'ip-address': '198.51.100.1/31' }, { id: 'pe2', device: 'junos-1', interface: 'et-0/0/3', 'ip-address': '198.51.100.3/31' }] }] })
    }
    return rc(req.method === 'DELETE' ? 204 : 201, null)
  }
  if (req.method === 'POST' && path.includes('/live-status/')) {
    const cmd = JSON.stringify(req.body ?? '')
    const base = path.includes('arista') ? aristaExec : xrExec
    if (cmd.includes('fail')) return rc(500, null, 'operation-failed: External error in the NED implementation for device: Connection refused')
    return rc(200, cmd.includes('show version') ? base : { [Object.keys(base)[0]]: { result: `\r\n${'Interface              Status    Protocol Description\r\n'}${Array.from({ length: 60 }, (_, i) => `Gi0/0/0/${i}           up        up       TO-PEER-${i}`).join('\r\n')}\r\n` } })
  }
  if (req.method === 'POST' && path.includes('/rpc/')) return rc(200, junosSoftware)
  if (req.method === 'POST') return rc(200, { 'tailf-ncs:output': { result: true, info: 'Done (mock)' } })
  if (req.method === 'GET' && path.includes('/live-status/')) return rc(200, { item: Array.from({ length: 12 }, (_, i) => ({ name: `entry-${i}`, state: i % 4 ? 'up' : 'down', counter: String(i * 1234) })) })
  return rc(404, null, `mock: no data at ${path}`)
}

export const nsoHandlers = [
  http.post<{ id: string }>(`${API}/nso-sources/:id/test`, async ({ params }) => {
    await delay(150)
    return HttpResponse.json({ success: true, message: 'Connection successful', version: params.id === 'nso-prod' ? '6.7.2' : '6.4.1' })
  }),
  http.post<{ id: string }>(`${API}/nso-sources/:id/restconf`, async ({ params, request }) => {
    await delay(120)
    return HttpResponse.json(restconf(params.id, await request.json() as Rc))
  }),
  http.post<{ id: string }>(`${API}/nso-sources/:id/jsonrpc`, async ({ params, request }) => {
    await delay(120)
    const { calls } = await request.json() as { calls: Call[] }
    return HttpResponse.json({ results: calls.map(c => jsonrpc(params.id, c)) })
  }),
]
