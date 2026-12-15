import { describe, expect, it } from 'vitest'
import {
  classifyNsoOutput, commandFieldOf, discoverDeviceCapabilities, execInput, matchDevicesForSession,
  matchSessionsForDevice, type NsoActionRef,
} from '../nsoDevice'
import type { NsoSchemaNode, NsoSchemaResult } from '../nsoSchema'
import type { NsoDevice } from '../../api/nso'
import xrLiveStatusJson from './fixtures/nso/xr-live-status.json'
import aristaLiveStatusJson from './fixtures/nso/arista-live-status.json'
import junosRpcJson from './fixtures/nso/junos-rpc-levels2.json'
import junosGsiJson from './fixtures/nso/junos-rpc-get-software-information.json'
import xrDeviceJson from './fixtures/nso/xr-device.json'
import xrExecOut from './fixtures/nso/xr-exec-output.json'
import junosSwOut from './fixtures/nso/junos-software-output.json'

const xrLive = xrLiveStatusJson as unknown as NsoSchemaResult
const aristaLive = aristaLiveStatusJson as unknown as NsoSchemaResult
const junosRpc = junosRpcJson as unknown as NsoSchemaResult
const junosGsi = junosGsiJson as unknown as NsoSchemaResult
const xrDevice = xrDeviceJson as unknown as NsoSchemaResult

const XR = '/ncs:devices/device{xr-1}'
const byLabel = (list: NsoActionRef[], label: string) => list.find(a => a.label === label)

describe('discoverDeviceCapabilities', () => {
  it('xr live-status: exec actions with commandField args (list) and state nodes', () => {
    const caps = discoverDeviceCapabilities(XR, { liveStatus: xrLive })
    const labels = caps.execActions.map(a => a.label)
    expect(labels).toEqual(expect.arrayContaining(['exec/any', 'exec/show']))
    const any = byLabel(caps.execActions, 'exec/any')!
    expect(any).toMatchObject({ group: 'live', name: 'any', commandField: 'args', commandIsList: true, allowed: true })
    expect(any.keypath).toBe('/ncs:devices/device{xr-1}/live-status/cisco-ios-xr-stats:exec/cisco-ios-xr-stats:any')
    const state = caps.stateNodes.map(s => s.label)
    expect(state).toEqual(expect.arrayContaining(['inventory', 'lldp']))
    expect(state).not.toContain('exec')
  })

  it('arista live-status: exec any/show and state interfaces', () => {
    const caps = discoverDeviceCapabilities('/ncs:devices/device{arista-1}', { liveStatus: aristaLive })
    expect(caps.execActions.map(a => a.label)).toEqual(expect.arrayContaining(['exec/any', 'exec/show']))
    expect(caps.stateNodes.map(s => s.label)).toContain('interfaces')
  })

  it('junos rpc levels 2: 182 rpcs, schema not loaded, labels are action names', () => {
    const caps = discoverDeviceCapabilities('/ncs:devices/device{junos-1}', { rpc: junosRpc })
    expect(caps.rpcs).toHaveLength(182)
    const gsi = byLabel(caps.rpcs, 'get-software-information')!
    expect(gsi).toMatchObject({ group: 'rpc', schemaLoaded: false })
    expect(gsi.keypath).toBe('/ncs:devices/device{junos-1}/rpc/jrpc:rpc-get-software-information/jrpc:get-software-information')
    expect(caps.execActions).toEqual([])
  })

  it('device actions come from the device node', () => {
    const caps = discoverDeviceCapabilities(XR, { device: xrDevice })
    const names = caps.deviceActions.map(a => a.name)
    expect(names).toEqual(expect.arrayContaining(['check-sync', 'compare-config', 'sync-from']))
    expect(byLabel(caps.deviceActions, 'check-sync')!.keypath).toBe('/ncs:devices/device{xr-1}/ncs:check-sync')
  })

  it('capabilities of a device with nothing mounted', () => {
    const caps = discoverDeviceCapabilities(XR, {
      liveStatus: { data: { kind: 'container', name: 'live-status', children: [] } },
      rpc: null,
    })
    expect(caps).toEqual({ deviceActions: [], execActions: [], liveActions: [], rpcs: [], stateNodes: [] })
  })

  it('access.execute false marks an action not allowed', () => {
    const clone = JSON.parse(JSON.stringify(xrLive)) as NsoSchemaResult
    const exec = (clone.data as NsoSchemaNode).children!.find(c => c.name === 'exec')!
    exec.children!.find(c => c.name === 'any')!.access = { execute: false }
    const caps = discoverDeviceCapabilities(XR, { liveStatus: clone })
    expect(byLabel(caps.execActions, 'exec/any')!.allowed).toBe(false)
    expect(byLabel(caps.execActions, 'exec/show')!.allowed).toBe(true)
  })
})

describe('commandFieldOf', () => {
  it('finds no command line in an RPC with only choices', () => {
    expect(commandFieldOf(junosGsi.data as NsoSchemaNode, junosGsi.meta)).toBeNull()
  })
})

describe('classifyNsoOutput', () => {
  it('turns CLI output into text with the prompt split off', () => {
    const out = classifyNsoOutput(xrExecOut)
    expect(out.kind).toBe('text')
    if (out.kind !== 'text') return
    const lines = out.text.split('\n')
    expect(lines[0]).toMatch(/UTC$/)
    expect(lines[1]).toMatch(/^Cisco IOS XR Software/)
    expect(out.text).not.toContain('\r')
    expect(out.prompt).toBe('RP/0/RP0/CPU0:xr-1#')
  })

  it('keeps structured RPC output as a tree', () => {
    const out = classifyNsoOutput(junosSwOut)
    expect(out.kind).toBe('tree')
    if (out.kind === 'tree') expect(JSON.stringify(out.value)).toContain('junos-version')
  })

  it('reports empty output', () => {
    expect(classifyNsoOutput({})).toEqual({ kind: 'empty' })
    expect(classifyNsoOutput(null)).toEqual({ kind: 'empty' })
    expect(classifyNsoOutput({ 'junos-rpc:output': {} })).toEqual({ kind: 'empty' })
  })
})

describe('execInput', () => {
  const ref = (over: Partial<NsoActionRef>): NsoActionRef => ({
    group: 'live', keypath: '/x', name: 'any', label: 'exec/any', description: '', allowed: true,
    commandField: 'args', commandIsList: true, schemaLoaded: true, ...over,
  })
  it('wraps a leaf-list command in an array', () => {
    expect(execInput(ref({}), 'show version')).toEqual({ args: ['show version'] })
  })
  it('sends a leaf command as a string and keeps options', () => {
    expect(execInput(ref({ commandField: 'cmd', commandIsList: false }), 'show clock', { 'admin-mode': [null] }))
      .toEqual({ cmd: 'show clock', 'admin-mode': [null] })
  })
})

describe('matching sessions and NSO devices', () => {
  const dev = (name: string, address: string): NsoDevice => ({
    name, address, port: 22, authgroup: null, description: null, nedType: 'cli', nedId: null, nedKey: null,
    cliProtocol: 'ssh', adminState: 'unlocked',
  })
  const sessions = [
    { id: 's1', name: 'edge-a', host: '10.0.0.1' },
    { id: 's2', name: 'edge-a-mgmt', host: '10.0.0.1' },
    { id: 's3', name: 'core-1', host: '10.0.0.9' },
  ]

  it('ambiguous matches are reported, not chosen', () => {
    const m = matchSessionsForDevice(sessions, dev('pe7', '10.0.0.1'))
    expect(m.best).toBeNull()
    expect(m.candidates.map(s => s.id)).toEqual(['s1', 's2'])
  })

  it('an exact name match beats address matches', () => {
    const m = matchSessionsForDevice(sessions, dev('edge-a', '10.0.0.1'))
    expect(m.best?.id).toBe('s1')
  })

  it('a short-name match is only a suggestion, never chosen on its own', () => {
    const m = matchSessionsForDevice(sessions, dev('core-1.lab.example', '192.0.2.1'))
    expect(m.best).toBeNull()
    expect(m.candidates.map(x => x.id)).toEqual(['s3'])
    expect(matchDevicesForSession([dev('core-1.siteb', '192.0.2.7')], { name: 'core-1.sitea', host: '192.0.2.99' }).best).toBeNull()
  })

  it('finds devices for a session', () => {
    const devices = [dev('core-1', '10.0.0.9'), dev('x', '10.0.0.9')]
    expect(matchDevicesForSession(devices, { name: 'core-1', host: '10.0.0.9' }).best?.name).toBe('core-1')
    expect(matchDevicesForSession(devices, { name: 'zzz', host: '10.0.0.9' })).toMatchObject({ best: null })
  })
})
