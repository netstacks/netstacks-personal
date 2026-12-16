import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({
  listNsoServicePoints: vi.fn(),
  nsoModuleResolver: vi.fn(),
  getNsoModel: vi.fn(),
  nsoRestconf: vi.fn(),
  runNsoAction: vi.fn(),
}))
vi.mock('../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...api }))
const confirm = vi.hoisted(() => ({ confirmDialog: vi.fn() }))
vi.mock('../../ConfirmDialog', () => confirm)

vi.mock('@monaco-editor/react', () => ({
  default: ({ value, language }: { value: string; language: string }) => (
    <textarea data-testid="code" data-language={language} readOnly value={value} onChange={() => {}} />
  ),
}))

import NsoServicesView from '../NsoServicesView'
import { clearNsoViewCache } from '../nsoViewCache'

const schema = {
  meta: { keypath: '/l3vpn:vpn/l3vpn', prefix: 'l3vpn', types: [] },
  data: { kind: 'list', name: 'l3vpn', qname: 'l3vpn:l3vpn', key: ['name'], children: [
    { kind: 'key', name: 'name', qname: 'l3vpn:name', type: { name: 'string', primitive: true } },
    { kind: 'leaf', name: 'customer', qname: 'l3vpn:customer', type: { name: 'string', primitive: true } },
  ] },
}
const instances = Array.from({ length: 30 }, (_, i) => [`acme-${String(i + 1).padStart(2, '0')}`])

beforeEach(() => {
  clearNsoViewCache()
  api.listNsoServicePoints.mockResolvedValue([{ path: '/l3vpn:vpn/l3vpn', keys: ['name'], description: 'L3VPN' }])
  api.nsoModuleResolver.mockResolvedValue((p: string) => p)
  api.getNsoModel.mockResolvedValue({ schema, instances })
  api.nsoRestconf.mockResolvedValue({ ok: true, status: 200, data: { 'l3vpn:l3vpn': [{ name: 'acme-07', customer: 'ACME' }] }, text: null, error: null, dry_run: false, dry_run_confirmed: false })
  confirm.confirmDialog.mockResolvedValue(false)
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

const withActions = {
  ...schema,
  data: { ...schema.data, children: [
    ...schema.data.children,
    { kind: 'action', name: 're-deploy', qname: 'l3vpn:re-deploy' },
    { kind: 'action', name: 'get-modifications', qname: 'l3vpn:get-modifications' },
  ] },
}

describe('NsoServicesView instance controls', () => {
  it('puts the change buttons and the instance actions above the form', async () => {
    api.getNsoModel.mockResolvedValue({ schema: withActions, instances })
    render(<NsoServicesView sourceId="s1" focusPath="/l3vpn:vpn/l3vpn" focusSeq={1} />)
    fireEvent.click(await screen.findByRole('button', { name: 'acme-07' }))
    const field = await screen.findByLabelText(/customer/)
    for (const name of ['Dry-run', 'Commit', 're-deploy']) {
      const button = screen.getByRole('button', { name })
      expect(button.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    expect(screen.getByRole('toolbar', { name: 'Instance actions' })).toBeInTheDocument()
  })

  it('offers get-modifications as its own tab, not as an action button', async () => {
    api.getNsoModel.mockResolvedValue({ schema: withActions, instances })
    api.runNsoAction.mockResolvedValue({ ok: true, status: 200, data: { 'l3vpn:output': { 'cli-c': { 'local-node': { data: 'devices device xr-1\n config\n  hostname pe1\n !\n!' } } } }, error: null })
    render(<NsoServicesView sourceId="s1" focusPath="/l3vpn:vpn/l3vpn" focusSeq={1} />)
    fireEvent.click(await screen.findByRole('button', { name: 'acme-07' }))
    expect(screen.queryByRole('button', { name: 'get-modifications' })).toBeNull()
    fireEvent.click(await screen.findByRole('tab', { name: 'Modifications' }))
    expect(await screen.findByRole('region', { name: 'Changes on xr-1' })).toBeInTheDocument()
  })

  it('has no Modifications tab when the service model has no get-modifications', async () => {
    render(<NsoServicesView sourceId="s1" focusPath="/l3vpn:vpn/l3vpn" focusSeq={1} />)
    fireEvent.click(await screen.findByRole('button', { name: 'acme-07' }))
    await screen.findByRole('tab', { name: 'Form' })
    expect(screen.queryByRole('tab', { name: 'Modifications' })).toBeNull()
  })
})

describe('NsoServicesView', () => {
  it('names the NSO server and the instance in the commit confirmation', async () => {
    render(<NsoServicesView sourceId="s1" sourceName="Prod" focusPath="/l3vpn:vpn/l3vpn" focusSeq={1} />)
    fireEvent.click(await screen.findByRole('button', { name: 'acme-07' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Commit' }))
    await waitFor(() => expect(confirm.confirmDialog).toHaveBeenCalled())
    const opts = confirm.confirmDialog.mock.calls[0][0] as { title: string; body: unknown }
    expect(opts.title).toBe('Commit to Prod?')
    expect(JSON.stringify(opts.body)).toContain('acme-07')
  })

  it('filters a long instance list', async () => {
    render(<NsoServicesView sourceId="s1" focusPath="/l3vpn:vpn/l3vpn" focusSeq={1} />)
    await screen.findByRole('button', { name: 'acme-07' })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter instances' }), { target: { value: '07' } })
    expect(screen.getByRole('button', { name: 'acme-07' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'acme-08' })).not.toBeInTheDocument()
  })

  it('keeps the model-path box and the service list header out of the scrolling list', async () => {
    render(<NsoServicesView sourceId="s1" />)
    const item = await screen.findByRole('button', { name: '/l3vpn:vpn/l3vpn' })
    expect(item.closest('.nso-pane-scroll')).not.toBeNull()
    expect(screen.getByRole('textbox', { name: 'Model path' }).closest('.nso-pane-scroll')).toBeNull()
  })

  it('shows a dry-run per device, with XML and JSON formatted and CLI left as text', async () => {
    api.nsoRestconf.mockImplementation(async (_id: string, req: { dry_run?: string }) => req.dry_run
      ? { ok: true, status: 200, text: null, error: null, dry_run: true, dry_run_confirmed: true, data: { 'dry-run-result': { native: { device: [
        { name: 'pe01.example.net', data: '<config><vrf><name>acme</name></vrf></config>' },
        { name: 'xr-1', data: 'vrf acme\n address-family ipv4 unicast\n' },
        { name: 'pe02.example.net', data: '{"vrf":{"name":"acme"}}' },
      ] } } } }
      : { ok: true, status: 200, data: { 'l3vpn:l3vpn': [{ name: 'acme-07', customer: 'ACME' }] }, text: null, error: null, dry_run: false, dry_run_confirmed: false })
    render(<NsoServicesView sourceId="s1" focusPath="/l3vpn:vpn/l3vpn" focusSeq={1} />)
    fireEvent.click(await screen.findByRole('button', { name: 'acme-07' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Dry-run' }))
    expect(await screen.findByRole('heading', { name: 'pe01.example.net' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'xr-1' })).toBeInTheDocument()
    const codes = screen.getAllByTestId('code') as HTMLTextAreaElement[]
    expect(codes.map(c => c.dataset.language)).toEqual(['xml', 'json'])
    expect(codes[0].value).toContain('\n  <vrf>')
    expect(codes[1].value).toBe('{\n  "vrf": {\n    "name": "acme"\n  }\n}')
    expect(screen.getByText(/address-family ipv4 unicast/).tagName).toBe('PRE')
  })

  it('highlights the payload and lets you edit it as JSON', async () => {
    render(<NsoServicesView sourceId="s1" focusPath="/l3vpn:vpn/l3vpn" focusSeq={1} />)
    fireEvent.click(await screen.findByRole('button', { name: 'acme-07' }))
    fireEvent.click(await screen.findByRole('tab', { name: 'Payload (JSON)' }))
    const code = await screen.findByTestId('code') as HTMLTextAreaElement
    expect(code.dataset.language).toBe('json')
    expect(code.value).toContain('"acme-07"')
    fireEvent.click(screen.getByRole('button', { name: 'Edit JSON' }))
    expect(screen.getByRole('textbox', { name: /restconf/i })).toBeInTheDocument()
  })
})
