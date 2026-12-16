import { describe, it, expect } from 'vitest'
import type { MopStep } from '../../../types/change'
import { buildNsoLaneSteps, nsoStartIssues, planHasNsoSteps, selectedNsoMap, withoutNsoSteps } from '../nsoLane'
import type { NsoSchemaLookup } from '../../../lib/nsoMopCli'

const base = (over: Partial<MopStep>): MopStep => ({
  id: 'x', order: 1, step_type: 'change', command: '', status: 'pending', execution_source: 'nso', device_scope: 'all', ...over,
})
const service = base({ id: 's1', order: 1, nso_kind: 'service', nso_target_label: 'l3vpn a', nso_request: { method: 'PUT', path: '/data/x' } })
const config = base({ id: 'c1', order: 2, nso_kind: 'config', command: 'interface Gi1\n description up' })
const rollback = base({ id: 'r1', order: 1, step_type: 'rollback', nso_kind: 'rollback', nso_rollback_of: 's1' })
const cli = base({ id: 'k1', order: 3, execution_source: 'cli', command: 'show ver' })
const noLookup: NsoSchemaLookup = async () => null
const devices = [{ name: 'pe1', nedType: 'cli' }, { name: 'pe2', nedType: 'cli' }]

describe('nsoLane', () => {
  it('planHasNsoSteps / withoutNsoSteps split the plan', () => {
    expect(planHasNsoSteps([cli])).toBe(false)
    expect(planHasNsoSteps([cli, service])).toBe(true)
    expect(withoutNsoSteps([cli, service, config]).map(s => s.id)).toEqual(['k1'])
  })

  it('builds lane steps; config steps become one NSO CLI text for every mapped device', async () => {
    const r = await buildNsoLaneSteps([service, config, cli], { sA: 'pe1', sB: 'pe2' }, devices, noLookup)
    expect(r.errors).toEqual([])
    expect(r.first.planIds).toEqual(['s1', 'c1'])
    const cfg = r.first.execSteps[1]
    expect(cfg.nso_devices).toEqual(['pe1', 'pe2'])
    expect(cfg.command).toContain('devices device pe1')
    expect(cfg.command).toContain('devices device pe2')
    expect(cfg.command).toContain('description up')
    expect(r.first.execSteps[0]).toMatchObject({ execution_source: 'nso', nso_kind: 'service', nso_request: { method: 'PUT', path: '/data/x' } })
  })

  it('rollback steps are a second batch whose target is remapped to the execution id', async () => {
    const r = await buildNsoLaneSteps([service, rollback], {}, devices, noLookup)
    expect(r.first.planIds).toEqual(['s1'])
    expect(r.second.planIds).toEqual(['r1'])
    const mapped = r.second.remap({ s1: 'exec-s1' })
    expect(mapped[0].nso_rollback_of).toBe('exec-s1')
    // step_order stays unique across the two batches
    const orders = [...r.first.execSteps, ...mapped].map(s => s.step_order)
    expect(new Set(orders).size).toBe(orders.length)
  })

  it('reports translation errors per device', async () => {
    const r = await buildNsoLaneSteps([config], { sA: 'j1' }, [{ name: 'j1', nedType: 'netconf' }], noLookup)
    expect(r.errors.length).toBeGreaterThan(0)
    expect(r.errors[0]).toMatch(/j1/)
  })

  it('nsoStartIssues: disabled, no server, unmapped config targets', () => {
    const sessions = [{ id: 'sA', name: 'pe1' }, { id: 'sB', name: 'pe2' }]
    expect(nsoStartIssues([cli], { enabled: false, sourceId: null, deviceMap: {}, sessions })).toEqual([])
    expect(nsoStartIssues([service], { enabled: false, sourceId: 'n', deviceMap: {}, sessions })[0]).toMatch(/turned off/)
    expect(nsoStartIssues([service], { enabled: true, sourceId: null, deviceMap: {}, sessions })[0]).toMatch(/NSO server/)
    expect(nsoStartIssues([config], { enabled: true, sourceId: 'n', deviceMap: { sA: 'pe1' }, sessions })).toEqual(['pe2 is not mapped to an NSO device (Devices tab)'])
    expect(nsoStartIssues([config], { enabled: true, sourceId: 'n', deviceMap: { sA: 'pe1', sB: 'pe2' }, sessions })).toEqual([])
    expect(nsoStartIssues([base({ id: 'e', nso_kind: 'service' })], { enabled: true, sourceId: 'n', deviceMap: {}, sessions })[0]).toMatch(/not finished/)
  })
})

describe('nsoLane — review fixes', () => {
  it('enterprise mode refuses a plan with NSO steps instead of dropping them', () => {
    expect(nsoStartIssues([service], { enabled: true, enterprise: true, sourceId: 'n', deviceMap: {}, sessions: [] })[0]).toMatch(/enterprise/i)
    expect(nsoStartIssues([cli], { enabled: true, enterprise: true, sourceId: null, deviceMap: {}, sessions: [] })).toEqual([])
  })

  it('config steps resolve variables per device; lane steps never get a fake device', async () => {
    const cfg = base({ id: 'c', nso_kind: 'config', command: 'hostname {{device.name}}-{{site}}' })
    const svc = base({ id: 's', nso_kind: 'service', nso_request: { method: 'PUT', path: '/data/x={{vpn}}', body: { d: '{{device.name}}' } } })
    const varsFor = (sid: string) => ({ site: sid === 'sA' ? 'ams' : 'den', 'device.name': sid === 'sA' ? 'pe1' : 'pe2' })
    const r = await buildNsoLaneSteps([cfg, svc], { sA: 'pe1', sB: 'pe2' }, devices, noLookup, { vpn: 'acme' }, varsFor)
    const c = r.first.execSteps.find(s => s.nso_kind === 'config')!
    expect(c.command).toContain('hostname pe1-ams')
    expect(c.command).toContain('hostname pe2-den')
    const s = r.first.execSteps.find(s => s.nso_kind === 'service')!
    expect(s.nso_request?.path).toBe('/data/x=acme')
    // {{device.*}} means nothing on the NSO lane: the start is blocked.
    expect(r.errors.join(' ')).toMatch(/\{\{device\.name\}\}/)
  })
})

describe('selectedNsoMap', () => {
  it('keeps only sessions selected on the Devices tab', () => {
    expect(selectedNsoMap({ a: 'pe1', b: 'pe2', c: 'pe3' }, new Set(['a', 'c']))).toEqual({ a: 'pe1', c: 'pe3' })
  })
})

describe('buildNsoLaneSteps — config label', () => {
  it('names the devices a config step really goes to', async () => {
    const cfg = base({ id: 'c', nso_kind: 'config', command: 'hostname x', nso_target_label: '5 devices' })
    const r = await buildNsoLaneSteps([cfg], { sA: 'pe1', sB: 'pe2' }, devices, noLookup)
    expect(r.first.execSteps[0].nso_target_label).toBe('pe1, pe2')
  })
})

import { exactNsoMatch } from '../nsoLane'

describe('exactNsoMatch (a MOP never maps a session to a guessed device)', () => {
  const devs = [
    { name: 'lab-rtr-01-core', address: '10.0.0.9' },
    { name: 'PE1', address: '192.0.2.10' },
  ] as never
  it('matches by exact name or address only', () => {
    expect(exactNsoMatch(devs, { name: 'pe1', host: '' })?.name).toBe('PE1')
    expect(exactNsoMatch(devs, { name: 'x', host: '192.0.2.10' })?.name).toBe('PE1')
    expect(exactNsoMatch(devs, { name: 'lab-rtr-01', host: '198.51.100.1' })).toBeNull()
  })
})
