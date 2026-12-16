import { describe, it, expect } from 'vitest'
import { parseCliCModifications, cliCDeviceToSet, cliCDeviceText, modificationsOptions, modificationsText } from '../nsoModifications'

// Shapes taken from NSO 6.7 get-modifications `outformat cli-c` (values invented).
const CLI_C = [
  'devices device xr-1',
  ' config',
  '  interface GigabitEthernet0/0/0/1',
  '   description "CUST acme"',
  '   ipv4 address 198.51.100.1 255.255.255.254',
  '  !',
  '  router bgp 65000',
  '   vrf acme',
  '    rd 65000:101',
  '   !',
  '  !',
  ' !',
  '!',
  'devices device junos-1',
  ' config',
  '  configuration system domain-name example.net',
  '  configuration system name-server 192.0.2.53',
  '   routing-instance mgmt',
  '  !',
  '  configuration system services ssh protocol-version [ v2 ]',
  '  configuration interfaces interface ae1',
  '   description uplink',
  '   exclude-hostname',
  '  !',
  ' !',
  '!',
  'services rfs-vrf acme',
  ' device xr-1',
  '!',
  'devices device xr-1',
  ' config',
  '  hostname pe1',
  ' !',
  '!',
].join('\n')

describe('parseCliCModifications', () => {
  it('splits the output per device, in order, merging repeated device blocks', () => {
    const r = parseCliCModifications(CLI_C)
    expect(r.devices.map(d => d.name)).toEqual(['xr-1', 'junos-1'])
  })

  it('keeps non-device blocks (stacked services) apart with their first line as title', () => {
    const r = parseCliCModifications(CLI_C)
    expect(r.other).toEqual([{ title: 'services rfs-vrf acme', text: 'services rfs-vrf acme\n device xr-1\n!' }])
  })

  it('returns nothing for empty output', () => {
    expect(parseCliCModifications('')).toEqual({ devices: [], other: [] })
  })
})

describe('cliCDeviceText (paste-ready device CLI)', () => {
  it('drops the NSO wrapper and indentation, keeping the device commands as written', () => {
    const xr = parseCliCModifications(CLI_C).devices[0]
    expect(cliCDeviceText(xr)).toBe([
      'interface GigabitEthernet0/0/0/1',
      ' description "CUST acme"',
      ' ipv4 address 198.51.100.1 255.255.255.254',
      '!',
      'router bgp 65000',
      ' vrf acme',
      '  rd 65000:101',
      ' !',
      '!',
      'hostname pe1',
    ].join('\n'))
  })

  it('keeps the closers the NED prints (`exit` on IOS-XR) so the paste leaves each sub-mode', () => {
    const d = parseCliCModifications([
      'devices device xr-2',
      ' config',
      '  router bgp 65000',
      '   address-family vpnv4 unicast',
      '   exit',
      '   address-family vpnv6 unicast',
      '   exit',
      '  exit',
      ' !',
      '!',
    ].join('\n')).devices[0]
    expect(cliCDeviceText(d)).toBe('router bgp 65000\n address-family vpnv4 unicast\n exit\n address-family vpnv6 unicast\n exit\nexit')
    expect(cliCDeviceToSet(d)).toEqual(['set router bgp 65000 address-family vpnv4 unicast', 'set router bgp 65000 address-family vpnv6 unicast'])
  })

  it('removes the NED root container a Junos device does not show', () => {
    const junos = parseCliCModifications(CLI_C).devices[1]
    expect(cliCDeviceText(junos).split('\n')[0]).toBe('system domain-name example.net')
  })

  it('keeps `no` in front of a removed top-level line', () => {
    const d = parseCliCModifications('devices device j\n config\n  no configuration system domain-name\n !\n!').devices[0]
    expect(cliCDeviceText(d)).toBe('no system domain-name')
  })
})

describe('cliCDeviceToSet (set / delete commands)', () => {
  it('gives one set command per leaf with its full path', () => {
    const junos = parseCliCModifications(CLI_C).devices[1]
    expect(cliCDeviceToSet(junos)).toEqual([
      'set system domain-name example.net',
      'set system name-server 192.0.2.53 routing-instance mgmt',
      'set system services ssh protocol-version v2',
      'set interfaces ae1 description uplink',
      'set interfaces ae1 exclude-hostname',
    ])
  })

  it('keeps quoted values intact', () => {
    const xr = parseCliCModifications(CLI_C).devices[0]
    expect(cliCDeviceToSet(xr)[0]).toBe('set interface GigabitEthernet0/0/0/1 description "CUST acme"')
  })

  it('turns `no` lines into delete commands under their parent', () => {
    const d = parseCliCModifications([
      'devices device j',
      ' config',
      '  configuration system syslog host 192.0.2.9',
      '   no exclude-hostname',
      '  !',
      '  no configuration snmp',
      ' !',
      '!',
    ].join('\n')).devices[0]
    expect(cliCDeviceToSet(d)).toEqual([
      'delete system syslog host 192.0.2.9 exclude-hostname',
      'delete snmp',
    ])
  })

  it('expands a leaf-list into one line per value', () => {
    const d = parseCliCModifications('devices device j\n config\n  configuration policy-options community c members [ a:1 b:2 ]\n !\n!').devices[0]
    expect(cliCDeviceToSet(d)).toEqual([
      'set policy-options community c members a:1',
      'set policy-options community c members b:2',
    ])
  })
})

describe('modificationsOptions (from the action model)', () => {
  const leaf = (name: string, extra: Record<string, unknown> = {}) => ({ kind: 'leaf', name, ...extra })
  const schema = {
    kind: 'action', name: 'get-modifications', children: [
      leaf('outformat', { is_action_input: true }),
      { kind: 'choice', name: 'c-direction', is_action_input: true, cases: [{ kind: 'case', name: 'reverse', children: [leaf('reverse', { is_action_input: true })] }] },
      { kind: 'choice', name: 'outformat', is_action_output: true, cases: [
        { kind: 'case', name: 'case-xml', children: [] },
        { kind: 'case', name: 'case-cli', children: [] },
        { kind: 'case', name: 'case-cli-c', children: [] },
      ] },
    ],
  }
  it('lists the output formats NSO offers and whether it can reverse', () => {
    expect(modificationsOptions(schema)).toEqual({ formats: ['xml', 'cli', 'cli-c'], reverse: true })
  })
  it('assumes nothing it cannot see', () => {
    expect(modificationsOptions({ kind: 'action', name: 'get-modifications', children: [] })).toEqual({ formats: [], reverse: false })
  })
})

describe('modificationsText (from the action output)', () => {
  it('joins the local data and every LSA service data block', () => {
    const data = { 'svc:output': { 'cli-c': { 'local-node': { data: 'devices device a\n!' }, 'lsa-service': [{ 'service-id': '/x', data: 'devices device b\n!' }] } } }
    expect(modificationsText(data)).toBe('devices device a\n!\ndevices device b\n!')
  })
  it('is empty when NSO returned nothing', () => {
    expect(modificationsText(null)).toBe('')
    expect(modificationsText({ 'svc:output': {} })).toBe('')
  })
})
