import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { useEffect, useState } from 'react'
import type { MopStep } from '../../../types/change'
import type { Session } from '../../../api/sessions'

const api = vi.hoisted(() => ({
  listNsoServicePoints: vi.fn(),
  nsoModuleResolver: vi.fn(),
  getNsoModel: vi.fn(),
  nsoRestconf: vi.fn(),
  listNsoDevices: vi.fn(),
}))
vi.mock('../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...api }))

vi.mock('@monaco-editor/react', () => ({
  default: ({ value, language, onChange, options }: { value: string; language: string; onChange?: (v: string) => void; options?: { ariaLabel?: string; readOnly?: boolean } }) => (
    <textarea aria-label={options?.ariaLabel} data-language={language} readOnly={options?.readOnly} value={value} onChange={e => onChange?.(e.target.value)} />
  ),
}))

import NsoStepEditor from '../NsoStepEditor'

const serviceSchema = {
  meta: { keypath: '/l3vpn:vpn/l3vpn', prefix: 'l3vpn', types: [] },
  data: { kind: 'list', name: 'l3vpn', qname: 'l3vpn:l3vpn', key: ['name'], children: [
    { kind: 'key', name: 'name', qname: 'l3vpn:name', type: { name: 'string', primitive: true } },
    { kind: 'leaf', name: 'customer', qname: 'l3vpn:customer', type: { name: 'string', primitive: true } },
    { kind: 'list', name: 'endpoint', qname: 'l3vpn:endpoint', key: ['id'], children: [
      { kind: 'key', name: 'id', qname: 'l3vpn:id', type: { name: 'string', primitive: true } },
      { kind: 'leaf', name: 'ce-device', qname: 'l3vpn:ce-device', type: { name: 'string', primitive: true } },
      { kind: 'leaf', name: 'vlan', qname: 'l3vpn:vlan', type: { name: 'uint16', primitive: true } },
    ] },
  ] },
}
const deviceSchema = {
  meta: { keypath: '/ncs:devices/device{pe1}', prefix: 'ncs', types: [] },
  data: { kind: 'list', name: 'device', qname: 'ncs:device', key: ['name'], children: [
    { kind: 'key', name: 'name', qname: 'ncs:name', type: { name: 'string', primitive: true } },
    { kind: 'action', name: 'check-sync', qname: 'ncs:check-sync' },
    { kind: 'action', name: 'sync-from', qname: 'ncs:sync-from' },
  ] },
}
const dev = (name: string, nedType: string) => ({
  name, address: '', port: null, authgroup: null, description: null,
  nedType, nedId: null, nedKey: null, cliProtocol: null, adminState: null,
})

const step = (over: Partial<MopStep> = {}): MopStep => ({
  id: 'st1', order: 0, step_type: 'change', command: '', status: 'pending', execution_source: 'nso', ...over,
})

let latest: MopStep
function Harness({ initial, sourceId = 'nso-a', deviceMap = {}, planSteps = [] }: {
  initial: MopStep; sourceId?: string | null; deviceMap?: Record<string, string>; planSteps?: MopStep[]
}) {
  const [s, setS] = useState(initial)
  useEffect(() => { latest = s }, [s])
  const sessions = [{ id: 's1', name: 'pe1', host: '' }, { id: 's2', name: 'j1', host: '' }] as Session[]
  return (
    <NsoStepEditor
      step={s}
      sourceId={sourceId}
      deviceMap={deviceMap}
      sessions={sessions}
      planSteps={planSteps}
      onChange={patch => setS(prev => ({ ...prev, ...patch }))}
    />
  )
}

beforeEach(() => {
  api.listNsoServicePoints.mockResolvedValue([{ path: '/l3vpn:vpn/l3vpn', keys: ['name'], description: 'L3VPN' }])
  api.nsoModuleResolver.mockResolvedValue((p: string) => p)
  api.getNsoModel.mockImplementation(async (_s: string, kp: string) =>
    kp.startsWith('/ncs:devices/device') && !kp.includes('/config')
      ? { schema: deviceSchema, instances: null }
      : kp.includes('/config')
        ? { schema: { data: { kind: 'container', name: 'config', children: [] } }, instances: null }
        : { schema: serviceSchema, instances: [['acme-07']] })
  api.nsoRestconf.mockResolvedValue({ ok: true, status: 200, data: { 'l3vpn:l3vpn': [{ name: 'acme-07', customer: 'ACME' }] }, text: null, error: null, dry_run: false, dry_run_confirmed: false })
  api.listNsoDevices.mockResolvedValue([dev('pe1', 'cli'), dev('j1', 'netconf')])
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

async function openService() {
  const svc = await screen.findByRole('combobox', { name: 'Service' })
  await waitFor(() => expect(screen.getByRole('option', { name: /l3vpn/ })).toBeInTheDocument())
  fireEvent.change(svc, { target: { value: '/l3vpn:vpn/l3vpn' } })
  return screen.findByRole('combobox', { name: 'Instance' })
}

describe('NsoStepEditor', () => {
  it('makes no NSO request and says where to choose a server when none is chosen', () => {
    render(<Harness initial={step({ nso_kind: 'service' })} sourceId={null} />)
    expect(screen.getByText(/Choose the NSO server in the Devices tab/)).toBeInTheDocument()
    expect(api.listNsoServicePoints).not.toHaveBeenCalled()
    expect(api.getNsoModel).not.toHaveBeenCalled()
  })

  it('offers kinds by step type', () => {
    const { unmount } = render(<Harness initial={step({ nso_kind: 'service' })} sourceId={null} />)
    const names = () => screen.getAllByRole('radio').map(r => r.getAttribute('aria-label') ?? r.textContent)
    expect(names()).toEqual(['Service', 'Device config', 'Payload'])
    unmount()
    render(<Harness initial={step({ step_type: 'pre_check', nso_kind: 'check' })} sourceId={null} />)
    expect(names()).toEqual(['Check'])
    cleanup()
    render(<Harness initial={step({ step_type: 'rollback', nso_kind: 'rollback' })} sourceId={null} />)
    expect(names()).toEqual(['Service', 'Device config', 'Payload', 'Rollback'])
  })

  it('starts a Rollback-phase NSO step as a rollback', () => {
    render(<Harness initial={step({ step_type: 'rollback' })} sourceId={null} />)
    expect(screen.getByRole('radio', { name: 'Rollback' })).toHaveAttribute('aria-checked', 'true')
  })

  it('shows one clean service name with the full path as a tooltip', async () => {
    render(<Harness initial={step({ nso_kind: 'service' })} />)
    const opt = await screen.findByRole('option', { name: 'l3vpn — L3VPN' })
    expect(opt).toHaveAttribute('title', '/l3vpn:vpn/l3vpn')
  })

  it('hides state-changing check actions until "Show all actions"', async () => {
    render(<Harness initial={step({ step_type: 'pre_check', nso_kind: 'check' })} deviceMap={{ s1: 'pe1' }} />)
    fireEvent.change(await screen.findByRole('combobox', { name: 'NSO device' }), { target: { value: 'pe1' } })
    await waitFor(() => expect(screen.getByRole('option', { name: 'check-sync' })).toBeInTheDocument())
    expect(screen.queryByRole('option', { name: 'sync-from' })).toBeNull()
    expect(screen.queryByText('Runs without a dry-run or approval')).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show all actions' }))
    expect(screen.getByRole('option', { name: 'sync-from' })).toBeInTheDocument()
    expect(screen.getByText('Runs without a dry-run or approval')).toBeInTheDocument()
  })

  it('labels rollback targets with phase, number, kind and label', () => {
    const planSteps = [
      step({ id: 'a', nso_kind: 'config', command: 'set system host-name r1', nso_target_label: '1 device' }),
      step({ id: 'b', nso_kind: 'service', nso_target_label: 'l3vpn acme' }),
    ]
    render(<Harness initial={step({ id: 'r', step_type: 'rollback', nso_kind: 'rollback' })} planSteps={planSteps} />)
    const texts = Array.from((screen.getByRole('combobox', { name: 'Step to undo' }) as HTMLSelectElement).options).map(o => o.text)
    expect(texts).toContain('Change #1: device config set system host-name r1')
    expect(texts).toContain('Change #2: service l3vpn acme')
  })

  it('builds a POST for a new service instance from the form', async () => {
    render(<Harness initial={step({ nso_kind: 'service' })} />)
    await openService()
    fireEvent.change(await screen.findByLabelText(/^name/), { target: { value: 'acme-99' } })
    fireEvent.change(screen.getByLabelText(/customer/), { target: { value: 'X' } })
    await waitFor(() => expect(latest.nso_request?.method).toBe('POST'))
    expect(latest.nso_request).toMatchObject({
      method: 'POST',
      path: '/data/l3vpn:vpn',
      body: { 'l3vpn:l3vpn': [{ name: 'acme-99', customer: 'X' }] },
      instance_path: '/data/l3vpn:vpn/l3vpn=acme-99',
    })
    expect(latest.nso_operation).toBe('create')
    expect(latest.nso_path).toBe('/l3vpn:vpn/l3vpn')
    expect(latest.nso_target_label).toBe('l3vpn acme-99')
  })

  it('"+ Add" on a list adds a row you can fill in', async () => {
    render(<Harness initial={step({ nso_kind: 'service' })} />)
    await openService()
    fireEvent.change(await screen.findByLabelText(/^name/), { target: { value: 'acme-99' } })
    const list = screen.getByText('endpoint').closest('fieldset')!
    fireEvent.click(within(list).getByRole('button', { name: '+ Add' }))
    expect(await within(list).findByText('New endpoint 1')).toBeInTheDocument()
    fireEvent.change(within(list).getByLabelText(/^id/), { target: { value: 'e1' } })
    await waitFor(() => expect(latest.nso_request?.body).toEqual({ 'l3vpn:l3vpn': [{ name: 'acme-99', endpoint: [{ id: 'e1' }] }] }))
    // a second add keeps the first row
    fireEvent.click(within(list).getByRole('button', { name: '+ Add' }))
    expect(await within(list).findByText('New endpoint 2')).toBeInTheDocument()
    expect(within(list).getAllByText('e1').length).toBeGreaterThan(0)
  })

  it('builds a PUT for an existing instance, starting from its current config', async () => {
    render(<Harness initial={step({ nso_kind: 'service' })} />)
    const inst = await openService()
    fireEvent.change(inst, { target: { value: JSON.stringify(['acme-07']) } })
    const customer = await screen.findByLabelText(/customer/)
    await waitFor(() => expect((customer as HTMLInputElement).value).toBe('ACME'))
    fireEvent.change(customer, { target: { value: 'ACME 2' } })
    await waitFor(() => expect(latest.nso_request?.method).toBe('PUT'))
    expect(latest.nso_request).toMatchObject({ path: '/data/l3vpn:vpn/l3vpn=acme-07', body: { 'l3vpn:l3vpn': [{ name: 'acme-07', customer: 'ACME 2' }] } })
    expect(latest.nso_keys).toEqual(['acme-07'])
  })

  it('builds a DELETE for deleting an instance', async () => {
    render(<Harness initial={step({ nso_kind: 'service' })} />)
    const inst = await openService()
    fireEvent.change(inst, { target: { value: JSON.stringify(['acme-07']) } })
    fireEvent.click(await screen.findByRole('radio', { name: 'Delete' }))
    await waitFor(() => expect(latest.nso_request).toEqual({ method: 'DELETE', path: '/data/l3vpn:vpn/l3vpn=acme-07' }))
    expect(latest.nso_operation).toBe('delete')
  })

  it('takes JSON edits into the request', async () => {
    render(<Harness initial={step({ nso_kind: 'service' })} />)
    await openService()
    fireEvent.change(await screen.findByLabelText(/^name/), { target: { value: 'acme-99' } })
    fireEvent.click(screen.getByRole('tab', { name: 'JSON' }))
    const body = { 'l3vpn:l3vpn': [{ name: 'acme-99', customer: 'From JSON' }] }
    fireEvent.change(screen.getByRole('textbox', { name: 'Service payload' }), { target: { value: JSON.stringify(body) } })
    await waitFor(() => expect(latest.nso_request?.body).toEqual(body))
  })

  it('guards a replace at /data in the payload editor', async () => {
    render(<Harness initial={step({ nso_kind: 'payload' })} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Replace' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'NSO payload' }), { target: { value: '{"a:x":{}}' } })
    expect(await screen.findByText(/Replace at \/data would swap/)).toBeInTheDocument()
    expect(latest.nso_request).toBeUndefined()
    fireEvent.click(screen.getByRole('radio', { name: 'Merge' }))
    await waitFor(() => expect(latest.nso_request).toMatchObject({ method: 'PATCH', path: '/data', body: { 'a:x': {} } }))
  })

  it('previews device config as sent to NSO, with model errors', async () => {
    render(<Harness initial={step({ nso_kind: 'config', command: 'hostname r1' })} deviceMap={{ s1: 'pe1' }} />)
    expect(await screen.findByDisplayValue(/devices device pe1/)).toBeInTheDocument()
    cleanup()
    render(<Harness initial={step({ nso_kind: 'config', command: 'set foo bar' })} deviceMap={{ s2: 'j1' }} />)
    expect(await screen.findByText(/"foo" is not in j1's model/)).toBeInTheDocument()
  })

  it('lists check actions from the model and builds the action request', async () => {
    render(<Harness initial={step({ step_type: 'pre_check', nso_kind: 'check' })} deviceMap={{ s1: 'pe1' }} />)
    fireEvent.change(await screen.findByRole('combobox', { name: 'NSO device' }), { target: { value: 'pe1' } })
    const action = await screen.findByRole('combobox', { name: 'Action' })
    await waitFor(() => expect(screen.getByRole('option', { name: 'check-sync' })).toBeInTheDocument())
    fireEvent.change(action, { target: { value: 'check-sync' } })
    await waitFor(() => expect(latest.nso_request).toEqual({ method: 'POST', path: '/data/ncs:devices/device=pe1/check-sync' }))
    expect(latest.nso_target_label).toBe('pe1 check-sync')
  })

  it('defaults a new check step to the single mapped device and stores the usual shape', async () => {
    render(<Harness initial={step({ step_type: 'pre_check', nso_kind: 'check' })} deviceMap={{ s1: 'pe1' }} />)
    await waitFor(() => expect(latest.nso_keys).toEqual(['pe1']))
    expect(latest.nso_path).toBe('/ncs:devices/device')
    expect(await screen.findByRole('combobox', { name: 'NSO device' })).toHaveValue('pe1')
    // still changeable
    fireEvent.change(screen.getByRole('combobox', { name: 'NSO device' }), { target: { value: 'j1' } })
    await waitFor(() => expect(latest.nso_keys).toEqual(['j1']))
  })

  it('does not guess among several mapped devices but lists them first as mapped', async () => {
    render(<Harness initial={step({ step_type: 'pre_check', nso_kind: 'check' })} deviceMap={{ s1: 'pe1', s2: 'j1' }} />)
    const select = await screen.findByRole('combobox', { name: 'NSO device' })
    expect(latest.nso_keys).toBeUndefined()
    expect(select).toHaveValue('')
    expect(within(select).getByRole('group', { name: 'Mapped on the Devices tab' })).toBeInTheDocument()
  })

  it.each([[{}], [{ s1: 'pe1' }]])('switches a check to a service instance and stays there (mapped: %j)', async (deviceMap) => {
    render(<Harness initial={step({ step_type: 'pre_check', nso_kind: 'check' })} deviceMap={deviceMap} />)
    await screen.findByRole('combobox', { name: 'NSO device' })
    fireEvent.click(screen.getByRole('radio', { name: 'Service instance' }))
    const inst = await openService()
    expect(screen.queryByRole('combobox', { name: 'NSO device' })).toBeNull()
    await waitFor(() => expect(within(inst).getByRole('option', { name: 'acme-07' })).toBeInTheDocument())
    fireEvent.change(inst, { target: { value: JSON.stringify(['acme-07']) } })
    await waitFor(() => expect(latest.nso_keys).toEqual(['acme-07']))
    expect(latest.nso_path).toBe('/l3vpn:vpn/l3vpn')
  })

  it('leaves a check step with no mapped device untouched', async () => {
    render(<Harness initial={step({ step_type: 'pre_check', nso_kind: 'check' })} deviceMap={{}} />)
    await screen.findByRole('combobox', { name: 'NSO device' })
    expect(latest.nso_keys).toBeUndefined()
  })

  it('lists only NSO change steps as rollback targets', () => {
    const planSteps = [
      step({ id: 'a', nso_kind: 'service', nso_target_label: 'l3vpn acme' }),
      step({ id: 'b', execution_source: 'cli', command: 'x' }),
      step({ id: 'c', step_type: 'pre_check', nso_kind: 'check' }),
    ]
    render(<Harness initial={step({ id: 'r', step_type: 'rollback', nso_kind: 'rollback' })} planSteps={planSteps} />)
    const target = screen.getByRole('combobox', { name: 'Step to undo' })
    const options = Array.from((target as HTMLSelectElement).options).map(o => o.value).filter(Boolean)
    expect(options).toEqual(['a'])
    fireEvent.change(target, { target: { value: 'a' } })
    expect(latest.nso_rollback_of).toBe('a')
  })
})
