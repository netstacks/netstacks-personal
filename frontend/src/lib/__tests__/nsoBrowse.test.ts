import { describe, it, expect } from 'vitest'
import { browseNode, dataRoots, keypathCrumbs, listColumns } from '../nsoBrowse'

const container = {
  meta: { keypath: '/ncs:devices/global-settings', prefix: 'ncs' },
  data: {
    kind: 'container', name: 'global-settings', qname: 'ncs:global-settings', info: { string: 'Global settings' },
    children: [
      { kind: 'leaf', name: 'connect-timeout', qname: 'ncs:connect-timeout', value: '30', default: '20', type: { name: 'uint32' }, units: 'seconds' },
      { kind: 'leaf', name: 'read-timeout', qname: 'ncs:read-timeout', default: '20', type: { name: 'uint32' } },
      { kind: 'leaf', name: 'trace', qname: 'ncs:trace', type: { name: 'string' } },
      { kind: 'leaf-list', name: 'tags', qname: 'ncs:tags', value: ['a', 'b'] },
      { kind: 'leaf', name: 'secret', qname: 'ncs:secret', hidden: true },
      { kind: 'choice', name: 'lock-choice', qname: 'ncs:lock-choice', active: 'wait', default: 'no-wait', cases: [
        { kind: 'case', name: 'wait', children: [{ kind: 'leaf', name: 'lock-timeout', qname: 'ncs:lock-timeout', value: '5' }] },
      ] },
      { kind: 'container', name: 'ssh-keep-alive', qname: 'ncs:ssh-keep-alive', exists: true },
      { kind: 'container', name: 'state', qname: 'ncs:state', config: false },
      { kind: 'list', name: 'group', qname: 'ncs:group', key: ['name'], info: 'Groups' },
      { kind: 'action', name: 'clear-trace', qname: 'ncs:clear-trace', info: { string: 'Clear traces' } },
    ],
  },
}

describe('browseNode', () => {
  const node = browseNode(container, '/ncs:devices/global-settings')

  it('lists leaves with their values, defaults and units', () => {
    expect(node.leaves.map(l => [l.name, l.value, l.isDefault])).toEqual([
      ['connect-timeout', '30', false],
      ['read-timeout', '20', true],
      ['trace', null, false],
      ['tags', 'a, b', false],
      ['lock-timeout', '5', false],
    ])
    expect(node.leaves[0].units).toBe('seconds')
  })

  it('skips hidden nodes', () => {
    expect(node.leaves.some(l => l.name === 'secret')).toBe(false)
  })

  it('gives each child container and list a keypath to open', () => {
    expect(node.children.map(c => [c.name, c.kind, c.keypath, c.config])).toEqual([
      ['ssh-keep-alive', 'container', '/ncs:devices/global-settings/ncs:ssh-keep-alive', true],
      ['state', 'container', '/ncs:devices/global-settings/ncs:state', false],
      ['group', 'list', '/ncs:devices/global-settings/ncs:group', true],
    ])
    expect(node.children[2].description).toBe('Groups')
  })

  it('collects actions', () => {
    expect(node.actions).toEqual([{ name: 'clear-trace', description: 'Clear traces' }])
  })

  it('describes the node itself', () => {
    expect(node.kind).toBe('container')
    expect(node.description).toBe('Global settings')
  })

  it('treats a list keypath with keys as an entry', () => {
    const entry = browseNode({ data: { kind: 'list', name: 'device', qname: 'ncs:device', key: ['name'], children: [] } }, '/ncs:devices/device{xr-1}')
    expect(entry.kind).toBe('entry')
    const list = browseNode({ data: { kind: 'list', name: 'device', qname: 'ncs:device', key: ['name'], children: [] } }, '/ncs:devices/device')
    expect(list.kind).toBe('list')
    expect(list.keys).toEqual(['name'])
  })
})

describe('listColumns', () => {
  it('uses the keys, then a few plain leaves from the same module', () => {
    const schema = { data: { kind: 'list', name: 'device', qname: 'ncs:device', key: ['name'], children: [
      { kind: 'key', name: 'name', qname: 'ncs:name' },
      { kind: 'leaf', name: 'address', qname: 'ncs:address' },
      { kind: 'leaf', name: 'port', qname: 'ncs:port' },
      { kind: 'leaf', name: 'extra', qname: 'other:extra' },
      { kind: 'leaf', name: 'secret', qname: 'ncs:secret', hidden: true },
      { kind: 'container', name: 'state', qname: 'ncs:state' },
      { kind: 'leaf', name: 'a', qname: 'ncs:a' },
      { kind: 'leaf', name: 'b', qname: 'ncs:b' },
      { kind: 'leaf', name: 'c', qname: 'ncs:c' },
    ] } }
    expect(listColumns(schema)).toEqual(['name', 'address', 'port', 'a', 'b'])
  })
})

describe('dataRoots', () => {
  it('turns RESTCONF top-level data into keypaths with YANG prefixes', () => {
    const body = { 'ietf-restconf:data': { 'tailf-ncs:services': {}, 'tailf-ncs:devices': {}, 'l3vpn:vpn': {}, 'unknown-mod:thing': {} } }
    expect(dataRoots(body, { 'tailf-ncs': 'ncs', l3vpn: 'l3vpn' })).toEqual([
      { name: 'devices', module: 'tailf-ncs', keypath: '/ncs:devices' },
      { name: 'services', module: 'tailf-ncs', keypath: '/ncs:services' },
      { name: 'vpn', module: 'l3vpn', keypath: '/l3vpn:vpn' },
    ])
  })
})

describe('keypathCrumbs', () => {
  it('gives a crumb per container, list and list entry', () => {
    expect(keypathCrumbs('/ncs:devices/device{xr-1}/config')).toEqual([
      { label: 'devices', keypath: '/ncs:devices' },
      { label: 'device', keypath: '/ncs:devices/device' },
      { label: 'xr-1', keypath: '/ncs:devices/device{xr-1}' },
      { label: 'config', keypath: '/ncs:devices/device{xr-1}/config' },
    ])
  })
  it('keeps quoted keys intact', () => {
    expect(keypathCrumbs('/x:a/b{"two words" 5}').at(-1)).toEqual({ label: 'two words 5', keypath: '/x:a/b{"two words" 5}' })
  })
})
