import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('../../../../api/client', () => ({ getClient: () => ({ http }), getCurrentMode: () => 'standalone' }))
const confirm = vi.hoisted(() => ({ confirmDialog: vi.fn() }))
vi.mock('../../../ConfirmDialog', () => confirm)

import NsoActionsPanel from '../NsoActionsPanel'
import { discoverDeviceCapabilities } from '../../../../lib/nsoDevice'
import type { NsoSchemaResult } from '../../../../lib/nsoSchema'
import type { NsoDevice } from '../../../../api/nso'
import junosRpc from '../../../../lib/__tests__/fixtures/nso/junos-rpc-levels2.json'
import junosGsi from '../../../../lib/__tests__/fixtures/nso/junos-rpc-get-software-information.json'
import junosOutput from '../../../../lib/__tests__/fixtures/nso/junos-software-output.json'

const device: NsoDevice = {
  name: 'junos-1', address: '10.0.0.3', port: 830, authgroup: 'default', description: null, nedType: 'netconf',
  nedId: 'juniper-junos-nc-4.19', nedKey: 'juniper-junos-nc-4.19:juniper-junos-nc-4.19', cliProtocol: null, adminState: 'unlocked',
}
const deviceSchema = {
  meta: { keypath: '/ncs:devices/device{junos-1}' },
  data: { kind: 'list', name: 'device', qname: 'ncs:device', children: [
    { kind: 'action', name: 'check-sync', qname: 'ncs:check-sync', children: [] },
    { kind: 'action', name: 'sync-from', qname: 'ncs:sync-from', children: [] },
  ] },
} as unknown as NsoSchemaResult
const MODULES: Record<string, string> = { ncs: 'tailf-ncs', jrpc: 'junos-rpc' }
const moduleOf = (p: string) => MODULES[p] ?? p
const caps = discoverDeviceCapabilities('/ncs:devices/device{junos-1}', { device: deviceSchema, rpc: junosRpc as unknown as NsoSchemaResult })
const model = { loading: false, error: null, caps, moduleOf }
const ok = (data: unknown, status = 200) => ({ data: { ok: true, status, data, text: null, error: null, dry_run: false, dry_run_confirmed: false } })

const restconf = () => http.post.mock.calls.filter(c => String(c[0]).endsWith('/restconf')).map(c => c[1])
const jsonrpc = () => http.post.mock.calls.filter(c => String(c[0]).endsWith('/jsonrpc')).map(c => c[1])

beforeEach(() => {
  http.post.mockReset()
  confirm.confirmDialog.mockReset()
  http.post.mockImplementation(async (url: string, body: { calls?: { method: string; params: Record<string, unknown> }[] }) => {
    if (url.endsWith('/jsonrpc')) {
      return { data: { results: body.calls!.map(c => (c.method === 'get_schema'
        ? { ok: true, result: junosGsi, error: null }
        : { ok: true, result: { config: 'system {\n  host-name junos-1;\n}\n' }, error: null })) } }
    }
    return ok(junosOutput)
  })
})
afterEach(() => cleanup())

const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

describe('NsoActionsPanel', () => {
  it('lists NED RPCs and filters them', async () => {
    render(<NsoActionsPanel sourceId="src1" device={device} model={model} />)
    const group = screen.getByRole('group', { name: 'NED RPCs' })
    expect(group).toHaveTextContent('get-software-information')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter actions' }), { target: { value: 'software-inf' } })
    expect(screen.getByRole('group', { name: 'NED RPCs' })).toHaveTextContent('get-software-information')
    expect(screen.getByRole('group', { name: 'NED RPCs' })).not.toHaveTextContent('get-interface-information')
  })

  it('loads an RPC schema once, confirms, runs it and shows the result tree', async () => {
    confirm.confirmDialog.mockResolvedValue(true)
    render(<NsoActionsPanel sourceId="src1" device={device} model={model} />)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter actions' }), { target: { value: 'get-software-information' } })
    fireEvent.click(screen.getByRole('button', { name: 'get-software-information' }))
    await waitFor(() => expect(jsonrpc()).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'get-software-information' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Run' }))
    await waitFor(() => expect(confirm.confirmDialog).toHaveBeenCalled())
    expect(JSON.stringify(confirm.confirmDialog.mock.calls[0][0])).toContain('junos-1')
    expect(await screen.findByText('junos-version')).toBeInTheDocument()
    expect(restconf()[0].path).toBe('/data/tailf-ncs:devices/device=junos-1/rpc/junos-rpc:rpc-get-software-information/get-software-information')
    expect(jsonrpc()).toHaveLength(1)
  })

  it('runs a read-only device action without asking', async () => {
    http.post.mockResolvedValue(ok({ 'tailf-ncs:output': { result: 'in-sync' } }))
    render(<NsoActionsPanel sourceId="src1" device={device} model={model} />)
    fireEvent.click(screen.getByRole('button', { name: 'check-sync' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Run' }))
    expect(await screen.findByText('in-sync')).toBeInTheDocument()
    expect(confirm.confirmDialog).not.toHaveBeenCalled()
    expect(restconf()[0].path).toBe('/data/tailf-ncs:devices/device=junos-1/check-sync')
  })
})

describe('NsoActionsPanel layout', () => {
  it('has a resizable divider and puts Run above the inputs and the result', async () => {
    confirm.confirmDialog.mockResolvedValue(true)
    render(<NsoActionsPanel sourceId="src1" device={device} model={model} />)
    expect(screen.getByRole('separator', { name: 'Resize panes' })).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter actions' }), { target: { value: 'get-software-information' } })
    fireEvent.click(screen.getByRole('button', { name: 'get-software-information' }))
    const runBtn = await screen.findByRole('button', { name: 'Run' })
    fireEvent.click(runBtn)
    const out = await screen.findByText('junos-version')
    expect(follows(runBtn, out)).toBe(true)
    const firstInput = document.querySelector('.nso-pane--detail input, .nso-pane--detail select')
    if (firstInput) expect(follows(runBtn, firstInput)).toBe(true)
  })
})
