import { describe, it, expect } from 'vitest'
import { toNsoCli, combineNsoCli, type NsoSchemaLookup } from '../nsoMopCli'

type Node = { kind?: string; name?: string; qname?: string; key?: string[]; children?: Node[]; cases?: Node[] }

const leaf = (name: string): Node => ({ kind: 'leaf', name })
// A NETCONF NED model in the shape NSO's get_schema returns (levels: 1 per call).
const MODEL: Node = {
  kind: 'container', name: 'config',
  children: [{
    kind: 'container', name: 'configuration', qname: 'junos:configuration',
    children: [
      { kind: 'container', name: 'interfaces', children: [
        { kind: 'list', name: 'interface-range', key: ['name'], children: [leaf('name')] },
        { kind: 'list', name: 'interface', key: ['name'], children: [
          leaf('name'), leaf('description'),
          { kind: 'list', name: 'unit', key: ['name'], children: [
            leaf('name'),
            { kind: 'container', name: 'family', children: [
              { kind: 'container', name: 'inet', children: [
                { kind: 'list', name: 'address', key: ['name'], children: [leaf('name')] },
              ] },
            ] },
          ] },
        ] },
      ] },
      { kind: 'container', name: 'system', children: [
        { kind: 'choice', name: 'host', cases: [{ kind: 'case', name: 'h', children: [leaf('host-name')] }] },
        { kind: 'list', name: 'name-server', key: ['name'], children: [leaf('name')] },
      ] },
      { kind: 'container', name: 'routing-instances', children: [
        { kind: 'list', name: 'apply-macro', key: ['name'], children: [leaf('name')] },
        { kind: 'list', name: 'instance', key: ['name'], children: [leaf('name'), leaf('instance-type')] },
      ] },
      { kind: 'container', name: 'routing', children: [
        { kind: 'list', name: 'a', key: ['name'], children: [leaf('name')] },
        { kind: 'list', name: 'b', key: ['name'], children: [leaf('name')] },
      ] },
      { kind: 'container', name: 'policy-options', children: [
        { kind: 'list', name: 'community', key: ['name'], children: [leaf('name'), { kind: 'leaf-list', name: 'members' }] },
      ] },
    ],
  }],
}

/** Resolves keypaths like /ncs:devices/device{j1}/config/junos:configuration/interfaces/interface. */
function fakeLookup(calls: string[] = []): NsoSchemaLookup {
  return async (keypath: string) => {
    calls.push(keypath)
    const m = /^\/ncs:devices\/device\{[^}]+\}\/config(.*)$/.exec(keypath)
    if (!m) return null
    let node: Node | undefined = MODEL
    const flat = (n: Node): Node[] => (n.children ?? []).flatMap(c => (c.kind === 'choice' ? (c.cases ?? []).flatMap(flat) : [c]))
    for (const seg of m[1].split('/').filter(Boolean)) {
      node = node && flat(node).find(c => (c.qname ?? c.name) === seg || c.name === seg)
      if (!node) return null
    }
    return node ?? null
  }
}

const junos = { name: 'j1', nedType: 'netconf' }

describe('toNsoCli', () => {
  it('wraps CLI-NED commands under devices device … config, keeping indentation', async () => {
    const r = await toNsoCli('interface Gi0/1\n description up\n\nhostname r1', { name: 'r1', nedType: 'cli' }, fakeLookup())
    expect(r.errors).toEqual([])
    expect(r.text).toBe('devices device r1\n config\n  interface Gi0/1\n   description up\n  hostname r1\n !\n!')
  })

  it('quotes a CLI device name with spaces', async () => {
    const r = await toNsoCli('hostname x', { name: 'my r1', nedType: 'cli' }, fakeLookup())
    expect(r.text.split('\n')[0]).toBe('devices device "my r1"')
  })

  it('translates a Junos set line, inserting the list the CLI hides', async () => {
    const r = await toNsoCli('set interfaces ae1 description up', junos, fakeLookup())
    expect(r.errors).toEqual([])
    expect(r.text).toBe('devices device j1 config configuration interfaces interface ae1 description up')
  })

  it('translates nested lists and leaf-list values', async () => {
    const r = await toNsoCli(
      'set interfaces ae1 unit 0 family inet address 192.0.2.1/31\nset policy-options community c members target:1:1',
      junos, fakeLookup())
    expect(r.errors).toEqual([])
    expect(r.text.split('\n')).toEqual([
      'devices device j1 config configuration interfaces interface ae1 unit 0 family inet address 192.0.2.1/31',
      'devices device j1 config configuration policy-options community c members [ target:1:1 ]',
    ])
  })

  it('looks through choices for a child', async () => {
    const r = await toNsoCli('set system host-name j1-new', junos, fakeLookup())
    expect(r.errors).toEqual([])
    expect(r.text).toBe('devices device j1 config configuration system host-name j1-new')
  })

  it('picks the hidden list the container is named after', async () => {
    const r = await toNsoCli('set routing-instances ri1 instance-type vrf', junos, fakeLookup())
    expect(r.errors).toEqual([])
    expect(r.text).toBe('devices device j1 config configuration routing-instances instance ri1 instance-type vrf')
  })

  it('names the candidates when a container hides one of several lists', async () => {
    const r = await toNsoCli('set routing x', junos, fakeLookup())
    expect(r.errors).toEqual(['line 1: "x" is not in j1\'s model (expected one of: a, b)'])
  })

  it('turns delete into no', async () => {
    const r = await toNsoCli('delete system name-server 192.0.2.53', junos, fakeLookup())
    expect(r.text).toBe('no devices device j1 config configuration system name-server 192.0.2.53')
  })

  it('reports a word that is not in the model, with its line number', async () => {
    const r = await toNsoCli('set system host-name a\nset interfaces ae1 bogus 1', junos, fakeLookup())
    expect(r.errors).toEqual(['line 2: "bogus" is not in j1\'s model'])
  })

  it('asks for set/delete on a NETCONF device given other CLI', async () => {
    const r = await toNsoCli('interfaces { ae1; }', junos, fakeLookup())
    expect(r.errors).toEqual(['line 1: use set/delete commands for j1'])
  })

  it('keeps quoted values whole', async () => {
    const r = await toNsoCli('set interfaces ae1 description "to core 1"', junos, fakeLookup())
    expect(r.errors).toEqual([])
    expect(r.text).toBe('devices device j1 config configuration interfaces interface ae1 description "to core 1"')
  })

  it('looks up each model node once', async () => {
    const calls: string[] = []
    const lookup = fakeLookup(calls)
    await toNsoCli('set interfaces ae1 description a\nset interfaces ae2 description b', junos, lookup)
    expect(new Set(calls).size).toBe(calls.length)
  })
})

describe('combineNsoCli', () => {
  it('joins devices in order', () => {
    expect(combineNsoCli([{ text: 'a' }, { text: '' }, { text: 'b' }])).toBe('a\nb')
  })
})
