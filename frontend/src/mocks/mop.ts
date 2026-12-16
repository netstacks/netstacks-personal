/**
 * In-memory MOP backend for `npm run dev:mock`: plans (changes), executions,
 * execution devices and steps, phase runs, and the NSO lane's dry-run →
 * approve → commit flow. Device steps "pass" with canned output; NSO steps
 * dry-run to a synthetic diff and commit with an incrementing rollback id.
 */
import { http, HttpResponse, delay } from 'msw'

const API = '*/api'
type Row = Record<string, unknown> & { id: string }

const now = () => new Date().toISOString()
let seq = 0
const newId = (p: string) => `${p}-${++seq}`
let rollbackSeq = 10040

const changes = new Map<string, Row>()
const executions = new Map<string, Row>()
const devices = new Map<string, Row>()
const steps = new Map<string, Row>()

const devicesOf = (execId: string) =>
  [...devices.values()].filter(d => d.execution_id === execId).sort((a, b) => Number(a.device_order) - Number(b.device_order))
const stepsOf = (deviceId: string) =>
  [...steps.values()].filter(s => s.execution_device_id === deviceId).sort((a, b) => Number(a.step_order) - Number(b.step_order))

function nsoDevicesOf(step: Row): string[] {
  return Array.isArray(step.nso_devices) && step.nso_devices.length ? step.nso_devices as string[] : ['pe1']
}

/** A synthetic NSO dry-run: one block per device the step touches. */
function dryRun(step: Row): string {
  const req = step.nso_request as { method?: string; path?: string; body?: unknown } | undefined
  if (step.nso_kind === 'config') {
    return nsoDevicesOf(step).map(d => `=== ${d} ===\n${String(step.command).split('\n').filter(l => !/^\s*(devices device|config|!)/.test(l.trim()) && l.trim()).map(l => `+ ${l.trim()}`).join('\n')}`).join('\n')
  }
  const body = req?.body ? JSON.stringify(req.body).slice(0, 120) : ''
  if (req?.method === 'DELETE') return `=== pe1 ===\n- (removed by ${req.path})`
  return `=== pe1 ===\n+ interface GigabitEthernet0/0/1.100\n+  description ${String(step.nso_target_label ?? 'service')}\n=== pe2 ===\n+ vrf definition ${body ? 'CUSTOMER' : 'X'}`
}

function runStep(step: Row, lane: Row): void {
  step.started_at = now()
  if (!lane.nso_source_id) {
    Object.assign(step, { status: 'passed', output: `${String(step.command)}\n(mock output)`, completed_at: now(), duration_ms: 420 })
    return
  }
  switch (step.nso_kind) {
    case 'check':
      Object.assign(step, { status: 'passed', output: '{ "result": "in-sync" }', completed_at: now(), duration_ms: 310 })
      return
    case 'rollback': {
      const target = steps.get(String(step.nso_rollback_of ?? ''))
      if (!target || target.status !== 'passed' || target.nso_rollback_id == null) {
        Object.assign(step, { status: 'skipped', output: `nothing to roll back: ${String(target?.nso_target_label ?? 'the step')} did not commit`, completed_at: now() })
        return
      }
      Object.assign(step, { status: 'awaiting_approval', nso_dry_run_output: `# rollback file ${String(target.nso_rollback_id)}\n- interface GigabitEthernet0/0/1.100`, nso_dry_run_hash: 'h-rb' })
      return
    }
    default:
      Object.assign(step, { status: 'awaiting_approval', nso_dry_run_output: dryRun(step), nso_dry_run_hash: `h-${step.id}`, output: 'Dry-run complete — waiting for approval' })
  }
}

function phaseResult(device: Row, stepType: string, ran: Row[], awaiting: boolean) {
  const passed = ran.filter(s => s.status === 'passed').length
  const failed = ran.filter(s => s.status === 'failed').length
  return {
    device_id: device.id, step_type: stepType, steps_executed: passed + failed, steps_passed: passed, steps_failed: failed,
    steps_skipped: ran.filter(s => s.status === 'skipped').length, snapshot_id: null,
    combined_output: ran.map(s => String(s.output ?? s.nso_dry_run_output ?? '')).join('\n\n'),
    stopped_early: false, post_command_error: null, awaiting_approval: awaiting,
  }
}

function runPhase(device: Row, stepType: string) {
  const phase = stepsOf(device.id).filter(s => s.step_type === stepType)
  if (phase.some(s => s.status === 'awaiting_approval')) return phaseResult(device, stepType, [], true)
  device.status = 'running'
  const ran: Row[] = []
  for (const s of phase.filter(p => p.status === 'pending')) {
    runStep(s, device)
    ran.push(s)
    if (s.status === 'awaiting_approval') {
      device.status = 'waiting'
      return phaseResult(device, stepType, ran, true)
    }
  }
  device.status = phase.some(s => s.status === 'failed') ? 'failed' : 'complete'
  return phaseResult(device, stepType, ran, false)
}

const notFound = () => HttpResponse.json({ error: 'Not found', code: 'NOT_FOUND' }, { status: 404 })

export const mopHandlers = [
  // Plans
  http.get(`${API}/changes`, () => HttpResponse.json([...changes.values()])),
  http.get<{ id: string }>(`${API}/changes/:id`, ({ params }) => changes.get(params.id) ? HttpResponse.json(changes.get(params.id)) : notFound()),
  http.post(`${API}/changes`, async ({ request }) => {
    const body = await request.json() as Record<string, unknown>
    const row: Row = { status: 'draft', created_by: 'user', mop_steps: [], ...body, id: newId('change'), created_at: now(), updated_at: now() }
    changes.set(row.id, row)
    return HttpResponse.json(row)
  }),
  http.put<{ id: string }>(`${API}/changes/:id`, async ({ params, request }) => {
    const row = changes.get(params.id)
    if (!row) return notFound()
    Object.assign(row, await request.json() as Record<string, unknown>, { updated_at: now() })
    return HttpResponse.json(row)
  }),
  http.delete<{ id: string }>(`${API}/changes/:id`, ({ params }) => { changes.delete(params.id); return new HttpResponse(null, { status: 204 }) }),
  http.get(`${API}/changes/:id/snapshots`, () => HttpResponse.json([])),

  // Executions
  http.get(`${API}/mop-executions`, () => HttpResponse.json([...executions.values()])),
  http.get<{ id: string }>(`${API}/mop-executions/:id`, ({ params }) => executions.get(params.id) ? HttpResponse.json(executions.get(params.id)) : notFound()),
  http.post(`${API}/mop-executions`, async ({ request }) => {
    const body = await request.json() as Record<string, unknown>
    const row: Row = { plan_revision: 1, status: 'pending', created_by: 'user', ...body, id: newId('exec'), created_at: now(), updated_at: now() }
    executions.set(row.id, row)
    return HttpResponse.json(row)
  }),
  http.put<{ id: string }>(`${API}/mop-executions/:id`, async ({ params, request }) => {
    const row = executions.get(params.id)
    if (!row) return notFound()
    Object.assign(row, await request.json() as Record<string, unknown>, { updated_at: now() })
    return HttpResponse.json(row)
  }),
  ...(['start', 'pause', 'resume', 'abort', 'complete'] as const).map(action =>
    http.post<{ id: string }>(`${API}/mop-executions/:id/${action}`, ({ params }) => {
      const row = executions.get(params.id)
      if (!row) return notFound()
      row.status = { start: 'running', pause: 'paused', resume: 'running', abort: 'aborted', complete: 'completed' }[action]
      if (action === 'start') row.started_at = now()
      if (action === 'complete' || action === 'abort') row.completed_at = now()
      return HttpResponse.json(row)
    })),

  // Devices + steps
  http.get<{ id: string }>(`${API}/mop-executions/:id/devices`, ({ params }) => HttpResponse.json(devicesOf(params.id))),
  http.post<{ id: string }>(`${API}/mop-executions/:id/devices`, async ({ params, request }) => {
    const body = await request.json() as Record<string, unknown>
    const row: Row = { status: 'pending', ...body, id: newId('dev'), execution_id: params.id }
    devices.set(row.id, row)
    return HttpResponse.json(row)
  }),
  http.get<{ id: string; dev: string }>(`${API}/mop-executions/:id/devices/:dev/steps`, ({ params }) => HttpResponse.json(stepsOf(params.dev))),
  http.post<{ id: string; dev: string }>(`${API}/mop-executions/:id/devices/:dev/steps`, async ({ params, request }) => {
    const body = await request.json() as Record<string, unknown>[] | { steps: Record<string, unknown>[] }
    const list = Array.isArray(body) ? body : body.steps
    const created = list.map(s => {
      const row: Row = { status: 'pending', mock_enabled: false, ...s, id: newId('step'), execution_device_id: params.dev }
      steps.set(row.id, row)
      return row
    })
    return HttpResponse.json(created)
  }),
  http.post<{ id: string; dev: string }>(`${API}/mop-executions/:id/devices/:dev/execute-phase`, async ({ params, request }) => {
    await delay(300)
    const device = devices.get(params.dev)
    if (!device) return notFound()
    const { step_type } = await request.json() as { step_type: string }
    return HttpResponse.json(runPhase(device, step_type))
  }),
  http.post<{ id: string; dev: string }>(`${API}/mop-executions/:id/devices/:dev/rollback`, async ({ params }) => {
    await delay(300)
    const device = devices.get(params.dev)
    return device ? HttpResponse.json(runPhase(device, 'rollback')) : notFound()
  }),
  http.get<{ id: string; dev: string }>(`${API}/mop-executions/:id/devices/:dev/diff`, ({ params }) => HttpResponse.json({
    pre_snapshot_id: null, post_snapshot_id: null, lines_added: [], lines_removed: [], has_changes: false, device_id: params.dev,
  })),
  http.post<{ id: string; step: string }>(`${API}/mop-executions/:id/steps/:step/execute`, async ({ params }) => {
    await delay(200)
    const step = steps.get(params.step)
    const device = step && devices.get(String(step.execution_device_id))
    if (!step || !device) return notFound()
    runStep(step, device)
    return HttpResponse.json(step)
  }),
  http.post<{ id: string; step: string }>(`${API}/mop-executions/:id/steps/:step/skip`, ({ params }) => {
    const step = steps.get(params.step)
    if (!step) return notFound()
    step.status = 'skipped'
    return HttpResponse.json(step)
  }),

  // NSO lane approval
  http.post<{ id: string; step: string }>(`${API}/mop-executions/:id/steps/:step/nso/commit`, async ({ params, request }) => {
    await delay(400)
    const step = steps.get(params.step)
    if (!step) return notFound()
    if (step.status !== 'awaiting_approval') return HttpResponse.json({ error: 'This step is not waiting for approval', code: 'NSO_NOT_APPROVABLE' }, { status: 409 })
    const { approved_by } = await request.json() as { approved_by: string }
    const isRollback = step.nso_kind === 'rollback'
    Object.assign(step, {
      status: 'passed', approved_by, approved_at: now(), completed_at: now(), duration_ms: 1800,
      nso_rollback_id: isRollback ? null : ++rollbackSeq,
      output: isRollback ? 'Rollback applied' : 'Commit complete',
      nso_modifications: step.nso_kind === 'service'
        ? 'devices device pe1\n config\n  interface GigabitEthernet0/0/1.100\n   description customer\n  !\n !\n!\ndevices device pe2\n config\n  vrf definition CUSTOMER\n  !\n !\n!'
        : null,
    })
    return HttpResponse.json(step)
  }),
  http.post<{ id: string; step: string }>(`${API}/mop-executions/:id/steps/:step/nso/reject`, async ({ params, request }) => {
    const step = steps.get(params.step)
    if (!step) return notFound()
    const { reason } = await request.json() as { reason?: string }
    Object.assign(step, { status: 'failed', error_message: `Rejected: ${reason || 'no reason given'}`, completed_at: now() })
    return HttpResponse.json(step)
  }),
]
