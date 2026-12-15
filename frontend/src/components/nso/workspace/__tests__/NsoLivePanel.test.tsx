import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('../../../../api/client', () => ({ getClient: () => ({ http }), getCurrentMode: () => 'standalone' }))
const confirm = vi.hoisted(() => ({ confirmDialog: vi.fn() }))
vi.mock('../../../ConfirmDialog', () => confirm)

import NsoLivePanel from '../NsoLivePanel'
import { discoverDeviceCapabilities } from '../../../../lib/nsoDevice'
import type { NsoSchemaResult } from '../../../../lib/nsoSchema'
import type { NsoDevice } from '../../../../api/nso'
import xrLiveStatus from '../../../../lib/__tests__/fixtures/nso/xr-live-status.json'
import xrExecOutput from '../../../../lib/__tests__/fixtures/nso/xr-exec-output.json'

const device: NsoDevice = {
  name: 'xr-1', address: '10.0.0.1', port: 22, authgroup: 'default', description: null, nedType: 'cli',
  nedId: 'cisco-iosxr-cli-7.76', nedKey: 'cisco-iosxr-cli-7.76:cisco-iosxr-cli-7.76', cliProtocol: 'ssh', adminState: 'unlocked',
}
const MODULES: Record<string, string> = { ncs: 'tailf-ncs', 'cisco-ios-xr-stats': 'tailf-ned-cisco-ios-xr-stats' }
const moduleOf = (p: string) => MODULES[p] ?? p
const caps = discoverDeviceCapabilities('/ncs:devices/device{xr-1}', { liveStatus: xrLiveStatus as unknown as NsoSchemaResult })
const model = { loading: false, error: null, caps, moduleOf }
const ok = (data: unknown, status = 200) => ({ data: { ok: true, status, data, text: null, error: null, dry_run: false, dry_run_confirmed: false } })

const restconfCalls = () => http.post.mock.calls.filter(c => String(c[0]).endsWith('/restconf')).map(c => c[1])

beforeEach(() => {
  http.post.mockReset()
  confirm.confirmDialog.mockReset()
})
afterEach(() => cleanup())

const run = (command: string) => {
  fireEvent.change(screen.getByRole('textbox', { name: 'Command' }), { target: { value: command } })
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
}

const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

describe('NsoLivePanel', () => {
  it('runs show version through exec/any and shows the text', async () => {
    http.post.mockResolvedValue(ok(xrExecOutput))
    render(<NsoLivePanel sourceId="src1" device={device} model={model} />)
    run('show version')
    expect(await screen.findByText(/Cisco IOS XR Software, Version 7\.5\.2/)).toBeInTheDocument()
    expect(restconfCalls()[0]).toEqual({
      method: 'POST',
      path: '/data/tailf-ncs:devices/device=xr-1/live-status/tailf-ned-cisco-ios-xr-stats:exec/any',
      body: { input: { args: ['show version'] } },
    })
    expect(confirm.confirmDialog).not.toHaveBeenCalled()
  })

  it('asks before a command that is not read-only and sends nothing when cancelled', async () => {
    confirm.confirmDialog.mockResolvedValue(false)
    render(<NsoLivePanel sourceId="src1" device={device} model={model} />)
    run('reload')
    await waitFor(() => expect(confirm.confirmDialog).toHaveBeenCalled())
    expect(JSON.stringify(confirm.confirmDialog.mock.calls[0][0])).toContain('reload')
    expect(JSON.stringify(confirm.confirmDialog.mock.calls[0][0])).toContain('xr-1')
    expect(restconfCalls()).toHaveLength(0)
  })

  it('shows NSO error-message on failed exec', async () => {
    http.post.mockResolvedValue({ data: { ok: false, status: 500, data: null, text: null, error: 'Device xr-1 is southbound locked', dry_run: false, dry_run_confirmed: false } })
    render(<NsoLivePanel sourceId="src1" device={device} model={model} />)
    run('show version')
    expect(await screen.findByText('Device xr-1 is southbound locked')).toBeInTheDocument()
    expect(screen.getByText(/HTTP 500/)).toBeInTheDocument()
  })

  it('a live-status read with no content shows that the device returned no data', async () => {
    http.post.mockResolvedValue(ok(null, 204))
    render(<NsoLivePanel sourceId="src1" device={device} model={model} />)
    const first = caps.stateNodes[0]
    fireEvent.click(screen.getByRole('button', { name: first.label }))
    expect(await screen.findByText('The device returned no data')).toBeInTheDocument()
    const call = restconfCalls()[0]
    expect(call.method).toBe('GET')
    expect(call.path).toMatch(/^\/data\/tailf-ncs:devices\/device=xr-1\/live-status\/.+\?depth=3$/)
  })

  it('keeps the command bar above the output, newest output first', async () => {
    http.post.mockResolvedValueOnce(ok({ 'tailf-ned-cisco-ios-xr-stats:output': { result: 'FIRST-OUT' } }))
      .mockResolvedValueOnce(ok({ 'tailf-ned-cisco-ios-xr-stats:output': { result: 'SECOND-OUT' } }))
    render(<NsoLivePanel sourceId="src1" device={device} model={model} />)
    run('show clock')
    const first = await screen.findByText(/FIRST-OUT/)
    run('show users')
    const second = await screen.findByText(/SECOND-OUT/)
    const input = screen.getByRole('textbox', { name: 'Command' })
    expect(follows(input, first)).toBe(true)
    expect(follows(second, first)).toBe(true)
  })

  it('Run again re-runs a command from its result', async () => {
    http.post.mockResolvedValue(ok(xrExecOutput))
    render(<NsoLivePanel sourceId="src1" device={device} model={model} />)
    run('show version')
    await screen.findByText(/Cisco IOS XR Software/)
    fireEvent.click(screen.getByRole('button', { name: 'Run show version again' }))
    await waitFor(() => expect(restconfCalls()).toHaveLength(2))
    expect((restconfCalls()[1] as { body: unknown }).body).toEqual({ input: { args: ['show version'] } })
  })

  it('Enter does not start a second run while one is running', async () => {
    let release: (v: unknown) => void = () => {}
    http.post.mockImplementation(() => new Promise(r => { release = r }))
    render(<NsoLivePanel sourceId="src1" device={device} model={model} />)
    run('show version')
    const input = screen.getByRole('textbox', { name: 'Command' })
    fireEvent.change(input, { target: { value: 'show clock' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(restconfCalls()).toHaveLength(1)
    release(ok(xrExecOutput))
  })
})
