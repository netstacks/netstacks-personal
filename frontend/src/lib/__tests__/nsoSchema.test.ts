import { describe, expect, it } from 'vitest'
import {
  buildEditRequest, buildFormModel, firstInstance, instancePath, jsonToValues, keypathToRestconf, keypathWithKeys,
  missingMandatory, parseKeypath, prefixResolver, schemaActions, summarizeFields, valuesToJson,
  collectPrefixNamespaces, schemaRoot, splitInstanceKeypath, instanceIdToKeypath,
  type NsoSchemaNode, type NsoSchemaResult, type NsoValues,
} from '../nsoSchema'
import xrLiveStatusJson from './fixtures/nso/xr-live-status.json'

const xrLiveStatus = xrLiveStatusJson as unknown as NsoSchemaResult

function findAction(schema: NsoSchemaResult, name: string): NsoSchemaNode {
  const walk = (n: NsoSchemaNode): NsoSchemaNode | null => {
    if (n.kind === 'action' && n.name === name) return n
    for (const c of n.children ?? []) { const hit = walk(c); if (hit) return hit }
    return null
  }
  const hit = walk(schemaRoot(schema)!)
  if (!hit) throw new Error(`no action ${name}`)
  return hit
}

const moduleOf = prefixResolver({ 'tailf-ncs': 'ncs', l3vpn: 'l3vpn', 'l3vpn-qos': 'qos' })

// Shaped like NSO's get_schema result for a service list.
const schema: NsoSchemaResult = {
  meta: {
    prefix: 'l3vpn',
    keypath: '/l3vpn:vpn/l3vpn',
    types: [
      { 'l3vpn:topology-type': [{ name: 'l3vpn:topology-type' }, { enumeration: [{ label: 'hub-spoke' }, { label: 'full-mesh' }] }] },
      { 'l3vpn:as-number': [{ name: 'l3vpn:as-number' }, { name: 'uint32' }] },
    ],
  },
  data: {
    kind: 'list',
    name: 'l3vpn',
    qname: 'l3vpn:l3vpn',
    info: { string: 'Layer 3 VPN' },
    key: ['name'],
    children: [
      { kind: 'leaf', name: 'as-number', qname: 'l3vpn:as-number', mandatory: true, type: { name: 'l3vpn:as-number' } },
      { kind: 'key', name: 'name', qname: 'l3vpn:name', type: { name: 'string', primitive: true } },
      { kind: 'leaf', name: 'topology', qname: 'l3vpn:topology', default: 'full-mesh', type: { name: 'l3vpn:topology-type' } },
      { kind: 'leaf', name: 'enabled', qname: 'l3vpn:enabled', type: { name: 'boolean', primitive: true } },
      { kind: 'leaf', name: 'big', qname: 'l3vpn:big', type: { name: 'uint64', primitive: true } },
      { kind: 'leaf', name: 'shutdown', qname: 'l3vpn:shutdown', type: { name: 'empty', primitive: true } },
      { kind: 'leaf-list', name: 'tags', qname: 'l3vpn:tags', type: { name: 'string', primitive: true } },
      { kind: 'leaf', name: 'oper-state', qname: 'l3vpn:oper-state', config: false, type: { name: 'string', primitive: true } },
      { kind: 'action', name: 're-deploy', qname: 'ncs:re-deploy', info: { string: 'Run the service code again' } },
      { kind: 'action', name: 'check-sync', qname: 'ncs:check-sync' },
      { kind: 'container', name: 'modified', qname: 'ncs:modified', config: false, children: [{ kind: 'leaf-list', name: 'devices' }] },
      {
        kind: 'container', name: 'policy', qname: 'qos:policy', presence: true,
        children: [{ kind: 'leaf', name: 'rate', qname: 'qos:rate', mandatory: true, type: { name: 'uint32', primitive: true } }],
      },
      {
        kind: 'list', name: 'endpoint', qname: 'l3vpn:endpoint', key: ['id'],
        children: [
          { kind: 'key', name: 'id', qname: 'l3vpn:id', type: { name: 'string', primitive: true } },
          { kind: 'leaf', name: 'ce-device', qname: 'l3vpn:ce-device', mandatory: true, is_leafref: true, leafref_target: '/ncs:devices/ncs:device/ncs:name', type: { name: 'leafref' } },
          {
            kind: 'choice', name: 'addressing',
            cases: [
              { kind: 'case', name: 'static', children: [{ kind: 'leaf', name: 'ip', qname: 'l3vpn:ip', type: { name: 'string', primitive: true } }] },
              { kind: 'case', name: 'dhcp', children: [{ kind: 'leaf', name: 'pool', qname: 'l3vpn:pool', type: { name: 'string', primitive: true } }] },
            ],
          },
        ],
      },
    ],
  },
}

const model = buildFormModel(schema)!
const field = (name: string) => model.children!.find(f => f.name === name)!

describe('buildFormModel', () => {
  it('reads the leafref target from leafref_targets, as NSO 6.x sends it', () => {
    const f = buildFormModel({ data: { kind: 'container', name: 'in', qname: 'ncs:in', children: [
      { kind: 'leaf', name: 'template-name', qname: 'ncs:template-name', is_leafref: true, leafref_targets: ['/ncs:devices/template/name'], type: { name: 'string', primitive: true } },
    ] } })
    expect(f?.children?.[0].leafrefTarget).toBe('/ncs:devices/template/name')
  })

  it('describes one list entry with keys first and read-only nodes left out', () => {
    expect(model.kind).toBe('list')
    expect(model.keys).toEqual(['name'])
    expect(model.description).toBe('Layer 3 VPN')
    expect(model.children!.map(f => f.name)).toEqual([
      'name', 'as-number', 'topology', 'enabled', 'big', 'shutdown', 'tags', 'policy', 'endpoint',
    ])
    expect(field('name').isKey).toBe(true)
  })

  it('reads types, enum values and defaults from the schema', () => {
    expect(field('topology')).toMatchObject({ input: 'enum', enumValues: ['hub-spoke', 'full-mesh'], default: 'full-mesh' })
    expect(field('as-number')).toMatchObject({ input: 'number', typeName: 'uint32', mandatory: true })
    expect(field('enabled').input).toBe('boolean')
    expect(field('shutdown').input).toBe('empty')
    expect(field('tags').kind).toBe('leaf-list')
    expect(field('policy')).toMatchObject({ kind: 'container', presence: true, prefix: 'qos' })
  })

  it('keeps nested lists, leafrefs and choices', () => {
    const endpoint = field('endpoint')
    expect(endpoint.keys).toEqual(['id'])
    const ce = endpoint.children!.find(f => f.name === 'ce-device')!
    expect(ce.leafrefTarget).toBe('/ncs:devices/ncs:device/ncs:name')
    const choice = endpoint.children!.find(f => f.kind === 'choice')!
    expect(choice.cases!.map(c => c.name)).toEqual(['static', 'dhcp'])
  })

  it('accepts data as a child array and types as a plain object', () => {
    const m = buildFormModel({
      meta: { prefix: 'x', types: { 'x:mode': [{ enumeration: [{ label: 'a' }, { label: 'b' }] }] } },
      data: [{ kind: 'leaf', name: 'mode', qname: 'x:mode', type: { name: 'x:mode' } }],
    })!
    expect(m.kind).toBe('container')
    expect(m.children![0]).toMatchObject({ name: 'mode', input: 'enum', enumValues: ['a', 'b'] })
  })

  it('turns an action into a form of its input parameters', () => {
    const m = buildFormModel({
      meta: { prefix: 'ncs' },
      data: {
        kind: 'action', name: 'sync-from', qname: 'ncs:sync-from',
        children: [
          { kind: 'leaf', name: 'dry-run', is_action_input: true, type: { name: 'empty', primitive: true } },
          { kind: 'leaf', name: 'result', is_action_output: true, type: { name: 'boolean', primitive: true } },
        ],
      },
    })!
    expect(m.children!.map(f => f.name)).toEqual(['dry-run'])
  })

  it('lists the actions the model declares', () => {
    expect(schemaActions(schema)).toEqual([
      { name: 're-deploy', description: 'Run the service code again' },
      { name: 'check-sync', description: '' },
    ])
  })
})

const values: NsoValues = {
  name: 'acme',
  'as-number': '65001',
  topology: 'hub-spoke',
  enabled: false,
  big: '18446744073709551615',
  shutdown: true,
  tags: ['gold', 'east'],
  policy: { rate: '100' },
  endpoint: [
    { id: 'e1', 'ce-device': 'ce0', addressing: { __case: 'static', ip: '10.0.0.1' } },
    { id: 'e2', 'ce-device': 'ce1', addressing: { __case: 'dhcp', pool: 'p1' } },
  ],
}

describe('valuesToJson', () => {
  const json = valuesToJson(model.children!, values, model.prefix, moduleOf)

  it('encodes leaves per RFC 7951', () => {
    expect(json).toMatchObject({
      name: 'acme',
      'as-number': 65001,
      topology: 'hub-spoke',
      enabled: false,
      big: '18446744073709551615',
      shutdown: [null],
      tags: ['gold', 'east'],
    })
  })

  it('qualifies a member from another module and flattens choices', () => {
    expect(json['l3vpn-qos:policy']).toEqual({ rate: 100 })
    expect(json.endpoint).toEqual([
      { id: 'e1', 'ce-device': 'ce0', ip: '10.0.0.1' },
      { id: 'e2', 'ce-device': 'ce1', pool: 'p1' },
    ])
  })

  it('leaves out anything not set', () => {
    expect(valuesToJson(model.children!, { name: 'x', tags: [], endpoint: [], policy: {} }, model.prefix, moduleOf)).toEqual({ name: 'x' })
  })

  it('emits an enabled presence container with no content', () => {
    expect(valuesToJson(model.children!, { policy: { __present: true } }, model.prefix, moduleOf)).toEqual({ 'l3vpn-qos:policy': {} })
  })

  it('round-trips through jsonToValues', () => {
    const back = jsonToValues(model.children!, json)
    expect(valuesToJson(model.children!, back, model.prefix, moduleOf)).toEqual(json)
    expect((back.endpoint as NsoValues[])[1].addressing).toEqual({ __case: 'dhcp', pool: 'p1' })
  })
})

describe('missingMandatory', () => {
  it('reports unset keys and mandatory leaves, including inside list rows', () => {
    expect(missingMandatory(model.children!, { endpoint: [{ id: 'e1' }] })).toEqual([
      'name', 'as-number', 'endpoint[1].ce-device',
    ])
  })

  it('ignores mandatory leaves inside an unused presence container', () => {
    expect(missingMandatory(model.children!, values)).toEqual([])
    expect(missingMandatory(model.children!, { ...values, policy: { __present: true } })).toEqual(['policy.rate'])
  })
})

describe('keypaths', () => {
  it('parses prefixes and keys, including quoted keys', () => {
    expect(parseKeypath('/ncs:devices/device{ce0}/config')).toEqual([
      { prefix: 'ncs', name: 'devices' },
      { name: 'device', keys: ['ce0'] },
      { name: 'config' },
    ])
    expect(parseKeypath('/x:l{"a b" c}')[0].keys).toEqual(['a b', 'c'])
    expect(parseKeypath('/x:if{GigabitEthernet0/1}')[0].keys).toEqual(['GigabitEthernet0/1'])
  })

  it('converts to a RESTCONF path with module names and encoded keys', () => {
    expect(keypathToRestconf('/ncs:devices/device{ce0}/check-sync', moduleOf)).toBe('/tailf-ncs:devices/device=ce0/check-sync')
    expect(keypathToRestconf('/ncs:services/l3vpn:l3vpn{a/b c}', moduleOf)).toBe('/tailf-ncs:services/l3vpn:l3vpn=a%2Fb,c')
    expect(keypathToRestconf('/unknown:top', moduleOf)).toBe('/unknown:top')
  })

  it('quotes keys that need it', () => {
    expect(keypathWithKeys('/l3vpn:vpn/l3vpn', ['acme'])).toBe('/l3vpn:vpn/l3vpn{acme}')
    expect(keypathWithKeys('/x:l', ['a b', 'c'])).toBe('/x:l{"a b" c}')
    expect(parseKeypath(keypathWithKeys('/x:l', ['a "b"']))[0].keys).toEqual(['a "b"'])
  })
})

describe('buildEditRequest', () => {
  it('creates a list entry with POST to the parent', () => {
    const req = buildEditRequest(model, '/l3vpn:vpn/l3vpn', { name: 'acme', 'as-number': '1' }, moduleOf, 'create')
    expect(req).toEqual({
      method: 'POST',
      path: '/data/l3vpn:vpn',
      body: { 'l3vpn:l3vpn': [{ name: 'acme', 'as-number': 1 }] },
    })
  })

  it('posts a top-level list to the data root', () => {
    expect(buildEditRequest(model, '/l3vpn:l3vpn', { name: 'a' }, moduleOf, 'create').path).toBe('/data')
  })

  it('replaces an existing entry with PUT at its own path', () => {
    const req = buildEditRequest(model, '/l3vpn:vpn/l3vpn', { name: 'acme' }, moduleOf, 'replace', ['acme'])
    expect(req.method).toBe('PUT')
    expect(req.path).toBe('/data/l3vpn:vpn/l3vpn=acme')
  })

  it('merges a container with PATCH', () => {
    const container = buildFormModel({
      meta: { prefix: 'ncs' },
      data: { kind: 'container', name: 'global-settings', qname: 'ncs:global-settings', children: [{ kind: 'leaf', name: 'connect-timeout', type: { name: 'uint32', primitive: true } }] },
    })!
    expect(buildEditRequest(container, '/ncs:devices/global-settings', { 'connect-timeout': '30' }, moduleOf, 'replace')).toEqual({
      method: 'PATCH',
      path: '/data/tailf-ncs:devices/global-settings',
      body: { 'tailf-ncs:global-settings': { 'connect-timeout': 30 } },
    })
  })
})

describe('instances', () => {
  it('builds the path of one entry', () => {
    expect(instancePath('/l3vpn:vpn/l3vpn', ['acme'], moduleOf)).toBe('/data/l3vpn:vpn/l3vpn=acme')
    expect(instancePath('/ncs:devices/global-settings', undefined, moduleOf)).toBe('/data/tailf-ncs:devices/global-settings')
  })

  it('unwraps a RESTCONF GET body', () => {
    expect(firstInstance({ 'l3vpn:l3vpn': [{ name: 'acme' }] })).toEqual({ name: 'acme' })
    expect(firstInstance({ 'tailf-ncs:global-settings': { a: 1 } })).toEqual({ a: 1 })
    expect(firstInstance(null)).toBeNull()
  })
})

describe('summarizeFields', () => {
  it('keeps what a payload needs', () => {
    const summary = summarizeFields(model.children!)
    expect(summary[0]).toEqual({ name: 'name', kind: 'leaf', type: 'string', key: true })
    expect(summary.find(s => s.name === 'topology')).toMatchObject({ enum: ['hub-spoke', 'full-mesh'], default: 'full-mesh' })
  })
})

describe('NED schemas (NSO 6.7 fixtures)', () => {
  it('collects prefix → namespace from a NED schema', () => {
    const m = collectPrefixNamespaces(schemaRoot(xrLiveStatus))
    expect(m.get('cisco-ios-xr-stats')).toBe('http://tail-f.com/ned/cisco-ios-xr-stats')
  })

  it('builds the XR exec/any input form with args', () => {
    const form = buildFormModel({ meta: xrLiveStatus.meta, data: findAction(xrLiveStatus, 'any') })!
    const names = form.children!.map(f => f.name)
    expect(names).toEqual(expect.arrayContaining(['args', 'admin-mode']))
    expect(names).not.toContain('result')
  })
})

describe('splitInstanceKeypath', () => {
  it('splits the keys of the last list entry off a keypath', () => {
    expect(splitInstanceKeypath('/l3vpn:vpn/l3vpn{acme}')).toEqual({ base: '/l3vpn:vpn/l3vpn', keys: ['acme'] })
    expect(splitInstanceKeypath('/x:a{"b }c" d}')).toEqual({ base: '/x:a', keys: ['b }c', 'd'] })
    expect(splitInstanceKeypath('/l3vpn:vpn/l3vpn')).toEqual({ base: '/l3vpn:vpn/l3vpn', keys: null })
    expect(splitInstanceKeypath('/ncs:devices/device{ce0}/config')).toEqual({ base: '/ncs:devices/device{ce0}/config', keys: null })
  })
})

describe('instanceIdToKeypath', () => {
  it('turns XPath key predicates into keypath key groups', () => {
    expect(instanceIdToKeypath("/l3vpn:vpn/l3vpn:l3vpn[l3vpn:name='acme']")).toBe('/l3vpn:vpn/l3vpn:l3vpn{acme}')
    expect(instanceIdToKeypath('/x:svc[a="one two"][b=\'2\']')).toBe('/x:svc{"one two" 2}')
    expect(instanceIdToKeypath('/l3vpn:vpn/l3vpn{acme}')).toBe('/l3vpn:vpn/l3vpn{acme}')
  })
})
