import { describe, expect, it, vi, beforeEach } from 'vitest'

const http = { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }
vi.mock('../client', () => ({ getClient: () => ({ http }), getCurrentMode: () => 'standalone' }))

import {
  nsoCliDryRun,
  cliFlavorForNed, listNsoDevices, listNsoServicePoints, matchNsoDevice, parseNsoDevice, renderNsoOutput,
  runNsoAction, terminalEndpoint, nsoDeviceModuleResolver, listNsoYangModules, getNsoModuleRoots, listNsoInstances, type NsoDevice, type NsoRestconfResponse,
} from '../nso'
import { keypathToRestconf, type NsoSchemaResult } from '../../lib/nsoSchema'
import xrLiveStatusJson from '../../lib/__tests__/fixtures/nso/xr-live-status.json'
import xrNedModules from '../../lib/__tests__/fixtures/nso/xr-ned-modules.json'

const res = (over: Partial<NsoRestconfResponse>): NsoRestconfResponse => ({
  ok: true, status: 200, data: null, text: null, error: null, dry_run: false, dry_run_confirmed: false, ...over,
})

const device = (over: Partial<NsoDevice>): NsoDevice => ({
  name: 'ce0', address: '10.0.0.1', port: 22, authgroup: null, description: null,
  nedType: 'cli', nedId: 'cisco-ios-cli-6.77', nedKey: 'cisco-ios-cli-6.77:cisco-ios-cli-6.77', cliProtocol: 'ssh', adminState: 'unlocked', ...over,
})

beforeEach(() => {
  http.get.mockReset()
  http.post.mockReset()
})

describe('parseNsoDevice', () => {
  it('reads inventory fields and the NED', () => {
    expect(parseNsoDevice({
      name: 'ce0', address: '10.0.0.1', port: 22, authgroup: 'default',
      'device-type': { cli: { 'ned-id': 'cisco-ios-cli-6.77:cisco-ios-cli-6.77', protocol: 'ssh' } },
      state: { 'admin-state': 'unlocked' },
    })).toEqual(device({ authgroup: 'default' }))
  })

  it('handles a NETCONF device and a missing name', () => {
    expect(parseNsoDevice({ name: 'pe1', address: 'pe1.lab', 'device-type': { netconf: { 'ned-id': 'x:juniper-junos-nc-4.6' } } }))
      .toMatchObject({ nedType: 'netconf', nedId: 'juniper-junos-nc-4.6', port: null, cliProtocol: null })
    expect(parseNsoDevice({ address: '1.1.1.1' })).toBeNull()
  })
})

describe('terminal mapping', () => {
  it('uses the NED port only for CLI NEDs', () => {
    expect(terminalEndpoint(device({ port: 2222 }))).toEqual({ protocol: 'ssh', port: 2222 })
    expect(terminalEndpoint(device({ cliProtocol: 'telnet', port: null }))).toEqual({ protocol: 'telnet', port: 23 })
    expect(terminalEndpoint(device({ nedType: 'netconf', port: 830 }))).toEqual({ protocol: 'ssh', port: 22 })
  })

  it('guesses the CLI flavor from the NED id', () => {
    expect(cliFlavorForNed('cisco-ios-cli-6.77')).toBe('cisco-ios')
    expect(cliFlavorForNed('cisco-iosxr-cli-7.38')).toBe('cisco-ios-xr')
    expect(cliFlavorForNed('cisco-nx-cli-5.20')).toBe('cisco-nxos')
    expect(cliFlavorForNed('juniper-junos-nc-4.6')).toBe('juniper')
    expect(cliFlavorForNed('some-vendor-gen-1.0')).toBe('auto')
    expect(cliFlavorForNed(null)).toBe('auto')
  })
})

describe('matchNsoDevice', () => {
  const devices = [device({}), device({ name: 'pe1.lab.example', address: '10.0.0.2' })]
  it('matches by name, then address, then short name', () => {
    expect(matchNsoDevice(devices, { name: 'CE0', host: 'x' })?.name).toBe('ce0')
    expect(matchNsoDevice(devices, { name: 'core', host: '10.0.0.2' })?.name).toBe('pe1.lab.example')
    expect(matchNsoDevice(devices, { name: 'pe1' })?.name).toBe('pe1.lab.example')
    expect(matchNsoDevice(devices, { name: 'nope', host: '9.9.9.9' })).toBeNull()
  })
})

describe('listNsoDevices', () => {
  it('asks only for inventory fields and sorts by name', async () => {
    http.post.mockResolvedValue({ data: res({ data: { 'tailf-ncs:device': [{ name: 'b', address: '2' }, { name: 'a', address: '1' }] } }) })
    const devices = await listNsoDevices('src1')
    expect(devices.map(d => d.name)).toEqual(['a', 'b'])
    const [url, body] = http.post.mock.calls[0]
    expect(url).toBe('/nso-sources/src1/restconf')
    expect(body.method).toBe('GET')
    expect(body.path).toContain('/data/tailf-ncs:devices/device?fields=')
    expect(body.path).not.toContain('config')
  })

  it('treats an empty list as no devices and surfaces NSO errors', async () => {
    http.post.mockResolvedValue({ data: res({ status: 204 }) })
    expect(await listNsoDevices('src1')).toEqual([])
    http.post.mockResolvedValue({ data: res({ ok: false, status: 401, error: 'NSO rejected the username or password' }) })
    await expect(listNsoDevices('src1')).rejects.toThrow('NSO rejected the username or password')
  })
})

describe('listNsoServicePoints', () => {
  it('accepts a bare array or a wrapped one', async () => {
    http.post.mockResolvedValue({ data: { results: [{ ok: true, result: [{ path: '/b:b', keys: ['name'] }, { path: '/a:a', description: 'A' }, { nope: 1 }], error: null }] } })
    expect(await listNsoServicePoints('s')).toEqual([
      { path: '/a:a', keys: [], description: 'A' },
      { path: '/b:b', keys: ['name'], description: '' },
    ])
    http.post.mockResolvedValue({ data: { results: [{ ok: true, result: { service_points: [{ path: '/c:c' }] }, error: null }] } })
    expect((await listNsoServicePoints('s')).map(p => p.path)).toEqual(['/c:c'])
  })

  it('throws NSO\'s error', async () => {
    http.post.mockResolvedValue({ data: { results: [{ ok: false, result: null, error: 'Method not found' }] } })
    await expect(listNsoServicePoints('s')).rejects.toThrow('Method not found')
  })
})

describe('runNsoAction', () => {
  it('posts to the action path with module names and wraps input', async () => {
    http.post.mockImplementation(async (url: string) => (url.endsWith('/jsonrpc')
      ? { data: { results: [{ ok: true, result: { 'tailf-ncs': 'ncs' }, error: null }] } }
      : { data: res({ data: { 'tailf-ncs:output': { result: 'in-sync' } } }) }))
    await runNsoAction('act-src', '/ncs:devices/device{ce0}/check-sync')
    await runNsoAction('act-src', '/ncs:devices/device{ce0}/sync-from', { 'dry-run': [null] })
    const calls = http.post.mock.calls.filter(c => c[0].endsWith('/restconf')).map(c => c[1])
    expect(calls[0]).toEqual({ method: 'POST', path: '/data/tailf-ncs:devices/device=ce0/check-sync', body: undefined })
    expect(calls[1].body).toEqual({ input: { 'dry-run': [null] } })
  })
})

describe('renderNsoOutput', () => {
  it('shows native dry-run output per device', () => {
    const text = renderNsoOutput(res({ data: { 'dry-run-result': { native: { device: [
      { name: 'ce0', data: 'interface Gi0/1\n description x\n' },
      { name: 'ce1', data: 'router bgp 1\n neighbor 1.1.1.1\n' },
    ] } } } }))
    expect(text).toBe('# ce0\ninterface Gi0/1\n description x\n\n# ce1\nrouter bgp 1\n neighbor 1.1.1.1')
  })

  it('formats XML and JSON embedded in string fields', () => {
    const xml = renderNsoOutput(res({ data: { 'dry-run-result': { native: { device: [{ name: 'pe01.example.net', data: '<rpc><edit-config><x>1</x></edit-config></rpc>' }] } } } }))
    expect(xml).toContain('# pe01.example.net\n<rpc>\n  <edit-config>')
    const json = renderNsoOutput(res({ data: { output: { result: '{"a":{"b":1}}' } } }))
    expect(json).toContain('  "a": {')
  })

  it('falls back to JSON for short results and reports errors', () => {
    expect(renderNsoOutput(res({ data: { 'tailf-ncs:output': { result: 'in-sync' } } }))).toContain('"result": "in-sync"')
    expect(renderNsoOutput(res({ status: 204 }))).toBe('Done (NSO returned no output).')
    expect(renderNsoOutput(res({ ok: false, status: 400, error: 'bad' }))).toBe('bad')
  })
})

describe('NED module resolution', () => {
  it('parses nedKey as the full ned-id', () => {
    expect(parseNsoDevice({ name: 'a', 'device-type': { cli: { 'ned-id': 'x-1.0:x-1.0' } } })!.nedKey).toBe('x-1.0:x-1.0')
  })

  it('resolves NED prefixes to RESTCONF module names', async () => {
    http.post.mockImplementation(async (url: string, body: { method?: string; path?: string }) => {
      if (url.endsWith('/jsonrpc')) return { data: { results: [{ ok: true, result: { 'tailf-ncs': 'ncs' }, error: null }] } }
      expect(body.path).toBe('/data/tailf-ncs:devices/ned-ids/ned-id=cisco-iosxr-cli-7.76%3Acisco-iosxr-cli-7.76/module?fields=name;namespace')
      return { data: res({ data: xrNedModules }) }
    })
    const moduleOf = await nsoDeviceModuleResolver('src-ned', 'cisco-iosxr-cli-7.76:cisco-iosxr-cli-7.76', [xrLiveStatusJson as unknown as NsoSchemaResult])
    expect(keypathToRestconf('/ncs:devices/device{xr-1}/live-status/cisco-ios-xr-stats:exec/any', moduleOf))
      .toBe('/tailf-ncs:devices/device=xr-1/live-status/tailf-ned-cisco-ios-xr-stats:exec/any')
  })
})

describe('model explorer roots', () => {
  it('lists YANG modules with their namespaces', async () => {
    http.post.mockResolvedValue({ data: res({ data: { 'ietf-yang-library:module': [
      { name: 'tailf-ncs', namespace: 'http://tail-f.com/ns/ncs' }, { name: 'a-mod', namespace: 'urn:a' }, { nope: 1 },
    ] } }) })
    expect(await listNsoYangModules('src-y')).toEqual([
      { name: 'a-mod', namespace: 'urn:a' }, { name: 'tailf-ncs', namespace: 'http://tail-f.com/ns/ncs' },
    ])
    expect(http.post.mock.calls[0][1]).toMatchObject({ method: 'GET', path: '/data/ietf-yang-library:modules-state/module?fields=name;namespace' })
  })

  it('reads a module top level by namespace', async () => {
    http.post.mockResolvedValue({ data: { results: [{ ok: true, result: { data: { kind: 'module', children: [] } }, error: null }] } })
    await getNsoModuleRoots('src-y', 'urn:a')
    expect(http.post.mock.calls[0][1]).toEqual({ calls: [{ method: 'get_schema', params: { namespace: 'urn:a', levels: 1, insert_values: false, evaluate_when_entries: false } }] })
  })
})

describe('listNsoInstances', () => {
  it('reads the key tuples of a list with get_list_keys', async () => {
    http.post.mockResolvedValue({ data: { results: [{ ok: true, result: { keys: [['acme'], ['beta', '2']] }, error: null }] } })
    expect(await listNsoInstances('src-i', '/l3vpn:vpn/l3vpn')).toEqual([['acme'], ['beta', '2']])
    expect(http.post.mock.calls[0][1]).toEqual({ calls: [{ method: 'get_list_keys', params: { path: '/l3vpn:vpn/l3vpn', chunk_size: 500 } }] })
  })
  it('throws the NSO error', async () => {
    http.post.mockResolvedValue({ data: { results: [{ ok: false, result: null, error: 'access denied' }] } })
    await expect(listNsoInstances('src-i', '/x:y')).rejects.toThrow('access denied')
  })
})

describe('nsoCliDryRun', () => {
  it('posts the CLI text for a dry-run and returns the outcome', async () => {
    http.post.mockResolvedValue({ data: { ok: true, output: '+ x', error: null } })
    expect(await nsoCliDryRun('n1', 'devices device a config\n x')).toEqual({ ok: true, output: '+ x', error: null })
    expect(http.post).toHaveBeenCalledWith('/nso-sources/n1/cli-dry-run', { text: 'devices device a config\n x', format: 'cli' })
  })
})
