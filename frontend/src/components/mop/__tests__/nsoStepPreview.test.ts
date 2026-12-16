import { describe, it, expect, vi } from 'vitest'
import type { MopStep } from '../../../types/change'
import { previewNsoStep, type NsoPreviewDeps } from '../nsoStepPreview'

const base = (over: Partial<MopStep>): MopStep => ({
  id: 'x', order: 1, step_type: 'change', command: '', status: 'pending', execution_source: 'nso', device_scope: 'all', ...over,
})
const ok = (data: unknown) => ({ ok: true, status: 200, data, text: null, error: null, dry_run: true, dry_run_confirmed: true })

function deps(over: Partial<NsoPreviewDeps> = {}): NsoPreviewDeps {
  return {
    deviceMap: { sA: 'pe1' },
    nsoDevices: [{ name: 'pe1', nedType: 'cli' }],
    lookup: async () => null,
    restconf: vi.fn(async () => ok({ 'dry-run-result': { cli: { 'local-node': { data: '+ x' } } } })),
    cliDryRun: vi.fn(async () => ({ ok: true, output: 'devices device pe1\n+ description up', error: null })),
    ...over,
  }
}

describe('previewNsoStep', () => {
  it('dry-runs a service step and never sends it as a commit', async () => {
    const d = deps()
    const r = await previewNsoStep(base({ nso_kind: 'service', nso_request: { method: 'PUT', path: '/data/x', body: { a: 1 } } }), d)
    expect(d.restconf).toHaveBeenCalledWith({ method: 'PUT', path: '/data/x', body: { a: 1 }, body_xml: undefined, dry_run: 'cli' })
    expect(r.success).toBe(true)
    expect(r.output).toContain('+ x')
  })

  it('dry-runs a payload step, keeping an XML body', async () => {
    const d = deps()
    await previewNsoStep(base({ nso_kind: 'payload', nso_request: { method: 'PATCH', path: '/data', body_xml: '<a/>' } }), d)
    expect(d.restconf).toHaveBeenCalledWith(expect.objectContaining({ method: 'PATCH', body_xml: '<a/>', dry_run: 'cli' }))
  })

  it('dry-runs device config through the NSO CLI for each mapped device', async () => {
    const d = deps()
    const r = await previewNsoStep(base({ nso_kind: 'config', command: 'interface Gi1\n description up' }), d)
    const sent = (d.cliDryRun as ReturnType<typeof vi.fn>).mock.calls[0][0] as string
    expect(sent).toContain('devices device pe1')
    expect(sent).toContain('description up')
    expect(r).toMatchObject({ success: true, output: expect.stringContaining('+ description up') })
    expect(d.restconf).not.toHaveBeenCalled()
  })

  it('runs a read-only check action as-is', async () => {
    const d = deps({ restconf: vi.fn(async () => ok({ 'tailf-ncs:output': { result: 'in-sync' } })) })
    const r = await previewNsoStep(base({ step_type: 'pre_check', nso_kind: 'check', nso_request: { method: 'POST', path: '/data/ncs:devices/device=pe1/check-sync' } }), d)
    expect(d.restconf).toHaveBeenCalledWith({ method: 'POST', path: '/data/ncs:devices/device=pe1/check-sync', body: undefined, body_xml: undefined })
    expect(r.output).toContain('in-sync')
  })

  it('refuses a check action that can change state', async () => {
    const d = deps()
    const r = await previewNsoStep(base({ step_type: 'pre_check', nso_kind: 'check', nso_request: { method: 'POST', path: '/data/ncs:devices/device=pe1/sync-from' } }), d)
    expect(r.success).toBe(false)
    expect(r.error).toMatch(/sync-from.*Execute/)
    expect(d.restconf).not.toHaveBeenCalled()
  })

  it('explains that a rollback can only be previewed once its change has run', async () => {
    const d = deps()
    const r = await previewNsoStep(base({ step_type: 'rollback', nso_kind: 'rollback', nso_rollback_of: 's1' }), d)
    expect(r.success).toBe(false)
    expect(r.error).toMatch(/Execute/)
    expect(d.restconf).not.toHaveBeenCalled()
    expect(d.cliDryRun).not.toHaveBeenCalled()
  })

  it('reports an unfinished step or unresolved variables without calling NSO', async () => {
    const d = deps()
    expect((await previewNsoStep(base({ nso_kind: 'service' }), d)).error).toMatch(/not finished/)
    const r = await previewNsoStep(base({ nso_kind: 'service', nso_request: { method: 'PUT', path: '/data/x={{vpn}}' } }), d)
    expect(r.error).toContain('{{vpn}}')
    expect(d.restconf).not.toHaveBeenCalled()
  })

  it('says when a config step has no device mapped to NSO', async () => {
    const r = await previewNsoStep(base({ nso_kind: 'config', command: 'x' }), deps({ deviceMap: {} }))
    expect(r.error).toMatch(/mapped/)
  })

  it('reports an NSO error', async () => {
    const d = deps({ restconf: vi.fn(async () => ({ ok: false, status: 400, data: null, text: null, error: 'bad leaf', dry_run: true, dry_run_confirmed: false })) })
    const r = await previewNsoStep(base({ nso_kind: 'service', nso_request: { method: 'PUT', path: '/data/x' } }), d)
    expect(r).toMatchObject({ success: false, error: 'bad leaf' })
  })
})
