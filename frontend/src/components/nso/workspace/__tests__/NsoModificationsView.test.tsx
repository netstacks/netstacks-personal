import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const api = vi.hoisted(() => ({ runNsoAction: vi.fn(), getNsoModel: vi.fn() }))
vi.mock('../../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...api }))
const clip = vi.hoisted(() => ({ copyToClipboard: vi.fn().mockResolvedValue(true) }))
vi.mock('../../../../lib/clipboard', async (orig) => ({ ...(await orig<object>()), ...clip }))
vi.mock('@monaco-editor/react', () => ({
  default: ({ value, path }: { value: string; path: string }) => <textarea data-testid={`code:${path}`} value={value} onChange={() => {}} />,
}))

import NsoModificationsView from '../NsoModificationsView'

const CLI_C = [
  'devices device xr-1', ' config', '  hostname pe1', '  interface Loopback0', '   description lo', '  exit', ' !', '!',
  'devices device junos-1', ' config', '  configuration system domain-name example.net', ' !', '!',
  'services rfs-vrf acme', ' device xr-1', '!',
].join('\n')
const DIFF = 'devices {\n    device xr-1 {\n        config {\n+           hostname pe1;\n        }\n    }\n}'
const out = (fmt: string, data: string) => ({ ok: true, status: 200, data: { 'svc:output': { [fmt]: { 'local-node': { data } } } }, error: null })
const MODEL = {
  schema: { data: { kind: 'action', name: 'get-modifications', children: [
    { kind: 'leaf', name: 'outformat', is_action_input: true },
    { kind: 'choice', name: 'c-direction', is_action_input: true, cases: [{ kind: 'case', name: 'reverse', children: [{ kind: 'leaf', name: 'reverse', is_action_input: true }] }] },
    { kind: 'choice', name: 'outformat', is_action_output: true, cases: [{ kind: 'case', name: 'case-xml' }, { kind: 'case', name: 'case-cli' }, { kind: 'case', name: 'case-cli-c' }] },
  ] } },
  instances: null,
}
const BASE = "/svc:svc{acme}"
const codeFor = (device: string) => within(screen.getByRole('region', { name: `Changes on ${device}` })).getByRole('textbox') as HTMLTextAreaElement

beforeEach(() => {
  localStorage.clear()
  api.getNsoModel.mockResolvedValue(MODEL)
  api.runNsoAction.mockImplementation(async (_s: string, _p: string, input: { outformat: string }) =>
    input.outformat === 'cli' ? out('cli', DIFF) : out(input.outformat, CLI_C))
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('NsoModificationsView', () => {
  it('shows each device the service changed, as device commands, by default', async () => {
    render(<NsoModificationsView sourceId="s1" baseKeypath={BASE} />)
    await waitFor(() => expect(codeFor('xr-1').value).toBe('hostname pe1\ninterface Loopback0\n description lo\nexit'))
    expect(codeFor('junos-1').value).toBe('system domain-name example.net')
    expect(api.runNsoAction).toHaveBeenCalledWith('s1', `${BASE}/get-modifications`, { outformat: 'cli-c' }, undefined)
  })

  it('switches to set commands without asking NSO again', async () => {
    render(<NsoModificationsView sourceId="s1" baseKeypath={BASE} />)
    await waitFor(() => expect(codeFor('junos-1')).toBeTruthy())
    fireEvent.click(screen.getByRole('radio', { name: 'Set' }))
    expect(codeFor('junos-1').value).toBe('set system domain-name example.net')
    expect(codeFor('xr-1').value.split('\n')[0]).toBe('set hostname pe1')
    expect(api.runNsoAction).toHaveBeenCalledTimes(1)
  })

  it("asks NSO for its own diff format for the NSO diff view", async () => {
    render(<NsoModificationsView sourceId="s1" baseKeypath={BASE} />)
    await waitFor(() => expect(codeFor('junos-1')).toBeTruthy())
    fireEvent.click(screen.getByRole('radio', { name: 'NSO diff' }))
    await waitFor(() => expect(api.runNsoAction).toHaveBeenLastCalledWith('s1', `${BASE}/get-modifications`, { outformat: 'cli' }, undefined))
    await waitFor(() => expect((screen.getByTestId(`code:nso://s1${BASE}/modifications.cli`) as HTMLTextAreaElement).value).toBe(DIFF))
  })

  it('asks for the undo commands when Reverse is on', async () => {
    render(<NsoModificationsView sourceId="s1" baseKeypath={BASE} />)
    fireEvent.click(await screen.findByRole('checkbox', { name: /Reverse/ }))
    await waitFor(() => expect(api.runNsoAction).toHaveBeenLastCalledWith('s1', `${BASE}/get-modifications`, { outformat: 'cli-c', reverse: [null] }, undefined))
  })

  it('offers no Reverse when the action does not take it', async () => {
    api.getNsoModel.mockResolvedValue({ ...MODEL, schema: { data: { kind: 'action', children: MODEL.schema.data.children.filter(c => c.name !== 'c-direction') } } })
    render(<NsoModificationsView sourceId="s1" baseKeypath={BASE} />)
    await waitFor(() => expect(codeFor('junos-1')).toBeTruthy())
    expect(screen.queryByRole('checkbox', { name: /Reverse/ })).toBeNull()
  })

  it("copies one device's commands", async () => {
    render(<NsoModificationsView sourceId="s1" baseKeypath={BASE} />)
    await waitFor(() => expect(codeFor('junos-1')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Copy commands for junos-1' }))
    expect(clip.copyToClipboard).toHaveBeenCalledWith('system domain-name example.net', expect.anything())
  })

  it('lists other NSO data the service wrote apart from the devices', async () => {
    render(<NsoModificationsView sourceId="s1" baseKeypath={BASE} />)
    expect(await screen.findByText(/Other NSO data this service wrote \(1\)/)).toBeTruthy()
  })

  it('says so when the service changed nothing', async () => {
    api.runNsoAction.mockResolvedValue(out('cli-c', ''))
    render(<NsoModificationsView sourceId="s1" baseKeypath={BASE} />)
    expect(await screen.findByText(/no modifications/i)).toBeTruthy()
  })

  it('shows the error NSO returns', async () => {
    api.runNsoAction.mockResolvedValue({ ok: false, status: 400, data: null, error: 'access denied' })
    render(<NsoModificationsView sourceId="s1" baseKeypath={BASE} />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/access denied/)
  })
})
