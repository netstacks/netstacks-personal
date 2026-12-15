import { describe, it, expect } from 'vitest'
import { serviceOverlay, overlayRuns, metaServices, parseServiceList } from '../nsoServiceOverlay'
import { nsoConfigToSetPaths } from '../nsoSetStyle'

const A = "/l3vpn:vpn/l3vpn[name='acme']"
const B = "/rfs-bgp:bgp/peer[id='pe1']"
const bp = (...ids: string[]) => ({ 'tailf-netconf:backpointer': ids, 'tailf-netconf:refcounter': ids.length })

const cli = `devices {
 device xr-1 {
  config {
   hostname xr-1;
   interface GigabitEthernet 0/0/0/1 {
    description "CUST acme";
    mtu 9000;
   }
   interface GigabitEthernet 0/0/0/2 {
    description uplink;
   }
   router bgp 65000 {
    neighbor 198.51.100.2 {
     remote-as 65001;
    }
   }
  }
 }
}`
const paths = nsoConfigToSetPaths(cli)

describe('serviceOverlay (leaf-level metadata)', () => {
  const meta = { 'tailf-ncs:config': {
    'tailf-ned-cisco-ios-xr:hostname': 'xr-1',
    'tailf-ned-cisco-ios-xr:interface': { GigabitEthernet: [
      { id: '0/0/0/1', '@': bp(A), description: 'CUST acme', '@description': bp(A), mtu: 9000 },
      { id: '0/0/0/2', description: 'uplink' },
    ] },
    'tailf-ned-cisco-ios-xr:router': { bgp: [{ 'as-no': 65000, neighbor: [{ id: '198.51.100.2', '@': bp(B), 'remote-as': 65001, '@remote-as': bp(A, B) }] }] },
  } }
  const o = serviceOverlay(paths, meta)

  it('lists the owning services once each', () => {
    expect(o.services).toEqual([A, B])
  })

  it('marks exactly the lines services own', () => {
    const owned = paths.map((p, i) => [p.join(' '), o.lineOwners[i].map(n => o.services[n])])
    expect(owned).toEqual([
      ['hostname xr-1', []],
      ['interface GigabitEthernet 0/0/0/1 description "CUST acme"', [A]],
      ['interface GigabitEthernet 0/0/0/1 mtu 9000', [A]], // inherits the entry's owner
      ['interface GigabitEthernet 0/0/0/2 description uplink', []],
      ['router bgp 65000 neighbor 198.51.100.2 remote-as 65001', [A, B]],
    ])
  })

  it('counts lines per service', () => {
    expect(o.lineCounts).toEqual([3, 1])
  })
})

describe('serviceOverlay (only containers and list entries annotated)', () => {
  it('lets a node\'s owners cover what is below it', () => {
    const meta = { 'tailf-ncs:config': { 'tailf-ned-cisco-ios-xr:interface': { GigabitEthernet: [
      { id: '0/0/0/1', '@': bp(A), description: 'CUST acme', mtu: 9000 },
    ] } } }
    const o = serviceOverlay(paths, meta)
    expect(o.lineOwners.map(x => x.length)).toEqual([0, 1, 1, 0, 0])
  })
})

describe('serviceOverlay (Junos root and hidden list keywords)', () => {
  it('matches Junos set lines', () => {
    const junosCli = 'devices { device mx-1 { config { configuration { interfaces { interface et-0/0/1 { description core; } } } } } }'
    const p = nsoConfigToSetPaths(junosCli)
    expect(p).toEqual([['interfaces', 'et-0/0/1', 'description', 'core']])
    const meta = { 'tailf-ncs:config': { 'junos:configuration': { interfaces: { interface: [{ name: 'et-0/0/1', '@': bp(A) }] } } } }
    expect(serviceOverlay(p, meta).lineOwners).toEqual([[0]])
  })
})

describe('serviceOverlay on a section', () => {
  it('reads a subtree fetched on its own', () => {
    const meta = { 'tailf-ned-cisco-ios-xr:interface': { GigabitEthernet: [{ id: '0/0/0/2', '@': bp(B) }] } }
    const o = serviceOverlay(paths, meta, [])
    expect(o.lineOwners[3]).toEqual([0])
  })
})

describe('overlayRuns', () => {
  it('merges neighbouring lines with the same owners into one range', () => {
    expect(overlayRuns([[], [0], [0], [0, 1], [], [1]])).toEqual([
      { start: 2, end: 3, owners: [0] },
      { start: 4, end: 4, owners: [0, 1] },
      { start: 6, end: 6, owners: [1] },
    ])
  })
  it('keeps only lines of the chosen services', () => {
    expect(overlayRuns([[0], [1], [0, 1]], new Set([1]))).toEqual([{ start: 2, end: 3, owners: [1] }])
  })
})

describe('serviceOverlay at scale', () => {
  it('handles 100,000 lines and 1,000 services in one pass', () => {
    const N = 20_000 // interfaces × 5 leaves = 100,000 lines
    const paths: string[][] = []
    const entries: Record<string, unknown>[] = []
    for (let i = 0; i < N; i++) {
      const id = `0/0/${i}`
      for (const leaf of ['description', 'mtu', 'speed', 'vlan', 'shutdown']) paths.push(['interface', 'Gi', id, leaf, 'x'])
      entries.push({ id, '@': bp(`/svc:s/i[name='s${i % 1000}']`), description: 'x', mtu: 'x', speed: 'x', vlan: 'x', shutdown: 'x' })
    }
    const t0 = performance.now()
    const o = serviceOverlay(paths, { 'tailf-ncs:config': { 'ned:interface': { Gi: entries } } })
    const runs = overlayRuns(o.lineOwners)
    const ms = performance.now() - t0
    expect(o.services).toHaveLength(1000)
    expect(o.lineOwners.every(x => x.length === 1)).toBe(true)
    expect(runs).toHaveLength(N) // one decoration per interface block, not per line
    expect(ms).toBeLessThan(3000)
    console.info(`overlay: ${paths.length} lines, ${o.services.length} services in ${ms.toFixed(0)} ms`)
  })
})

describe("serviceOverlay with NSO's string backpointers", () => {
  const junosCli = `devices { device mx-1 { config { configuration {
    interfaces { interface et-0/0/1 { description core; unit 0 { family { inet { address 198.51.100.1/31; } } } } }
    routing-instances { instance CUST_A { instance-type vrf; } }
    version 25.2R2;
  } } } }`
  const paths = nsoConfigToSetPaths(junosCli)
  const meta = { 'tailf-ncs:config': { 'junos:configuration': {
    version: '25.2R2',
    interfaces: { interface: [{ name: 'et-0/0/1', '@': { 'tailf_netconf:refcount': 2, 'tailf_netconf:backpointer': '[ /rfs-igp:rfs-igp{site-a} /rfs-policy:rfs-policy{"two words"} ]' },
      description: 'core', unit: [{ name: 0, family: { inet: { address: [{ name: '198.51.100.1/31' }] } } }] }] },
    'routing-instances': { instance: [{ name: 'CUST_A', '@': { 'tailf_netconf:backpointer': '[ /rfs-vrf:rfs-vrf{CUST_A} ]' }, 'instance-type': 'vrf' }] },
  } } }
  const o = serviceOverlay(paths, meta)

  it('splits the bracketed list into service keypaths', () => {
    expect(o.services).toEqual(['/rfs-igp:rfs-igp{site-a}', '/rfs-policy:rfs-policy{"two words"}', '/rfs-vrf:rfs-vrf{CUST_A}'])
  })

  it('gives every line below an owned entry its owners', () => {
    expect(paths.map((p, i) => [p.join(' '), o.lineOwners[i].length])).toEqual([
      ['interfaces et-0/0/1 description core', 2],
      ['interfaces et-0/0/1 unit 0 family inet address 198.51.100.1/31', 2],
      ['routing-instances CUST_A instance-type vrf', 1],
      ['version 25.2R2', 0],
    ])
  })

  it('reports owned nodes that match no line, for diagnosis', () => {
    const extra = { 'tailf-ncs:config': { 'junos:configuration': { 'policy-options': { 'prefix-list': [{ name: 'X', '@': { 'tailf_netconf:backpointer': '[ /a:b{c} ]' } }] } } } }
    const r = serviceOverlay(paths, extra)
    expect(r.unmatched).toEqual({ count: 1, examples: ['policy-options prefix-list X'] })
  })
})

describe('serviceOverlay with key names in the CLI', () => {
  const cli = `aaa {
    authorization { cmdrules cmdrule 1 { context * ; command show ; } }
    group { server { tacacs+ T1 { vrf MGMT ; server-private 192.0.2.5 port 49 { timeout 5 ; } } } }
  }
  logging { source-interface-vrf { source-interface vrf MGMT { interface Mgmt0 ; } } }`
  const paths = nsoConfigToSetPaths(cli)
  const bp = (s: string) => ({ 'tailf_netconf:backpointer': `[ /s:s{${s}} ]` })
  const meta = { 'tailf-ncs:config': {
    'x:aaa': {
      authorization: { cmdrules: [{ cmdrule: 1, context: '*', command: 'show', '@': bp('rules') }] },
      group: { server: { tacacs: [{ name: 'T1', vrf: 'MGMT', 'server-private': [{ address: '192.0.2.5', port: 49, timeout: 5, '@': bp('tac') }] }] } },
    },
    'x:logging': { 'source-interface-vrf': { 'source-interface': [{ vrf: 'MGMT', interface: 'Mgmt0', '@': bp('log') }] } },
  } }
  const o = serviceOverlay(paths, meta)
  const owner = (line: string) => o.lineOwners[paths.findIndex(p => p.join(' ') === line)].map(i => o.services[i])

  it('matches a key printed with its name', () => {
    expect(owner('aaa authorization cmdrules cmdrule 1 context *')).toEqual(['/s:s{rules}'])
    expect(owner('aaa authorization cmdrules cmdrule 1 command show')).toEqual(['/s:s{rules}'])
    expect(owner('logging source-interface-vrf source-interface vrf MGMT interface Mgmt0')).toEqual(['/s:s{log}'])
  })
  it('matches several keys, bare and named', () => {
    expect(owner('aaa group server tacacs+ T1 server-private 192.0.2.5 port 49 timeout 5')).toEqual(['/s:s{tac}'])
    expect(owner('aaa group server tacacs+ T1 vrf MGMT')).toEqual([])
  })
  it('follows a node the CLI prints under another name (tacacs → tacacs+)', () => {
    expect(o.unmatched.examples.filter(e => e.includes('tacacs'))).toEqual([])
  })
  it('leaves nothing unmatched', () => {
    expect(o.unmatched.count).toBe(0)
  })
})

describe('service lists', () => {
  it('collects every backpointer in a metadata tree, once each', () => {
    expect(metaServices({ c: { a: [{ '@': { 'tailf_netconf:backpointer': '[ /a:a{x} /b:b{y} ]' } }], '@leaf': { 'x:backpointer': ['/a:a{x}'] } } })).toEqual(['/a:a{x}', '/b:b{y}'])
  })
  it('reads a service-list as an array or as one bracketed string', () => {
    expect(parseServiceList(["/a:a[n='x']"])).toEqual(["/a:a[n='x']"])
    expect(parseServiceList('[ /a:a{x} /b:b{"y z"} ]')).toEqual(['/a:a{x}', '/b:b{"y z"}'])
    expect(parseServiceList(undefined)).toEqual([])
  })
})
