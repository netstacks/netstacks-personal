import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const api = vi.hoisted(() => ({ nsoJsonRpc: vi.fn(), getNsoDeviceConfigMeta: vi.fn(), listNsoDeviceConfigSections: vi.fn() }))
vi.mock('../../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...api }))
vi.mock('@monaco-editor/react', () => ({
  default: ({ value }: { value: string }) => <textarea data-testid="code" value={value} onChange={() => {}} />,
}))

import NsoConfigPanel from '../NsoConfigPanel'
import type { NsoDevice } from '../../../../api/nso'

const device: NsoDevice = {
  name: 'xr-1', address: '192.0.2.11', port: 22, authgroup: 'default', description: null, nedType: 'cli',
  nedId: 'cisco-iosxr-cli-7.52', nedKey: null, cliProtocol: null, adminState: 'unlocked',
}
const A = "/l3vpn:vpn/l3vpn[name='acme']"
const B = "/l3vpn:vpn/l3vpn[name='globex']"
const C = "/rfs-bgp:bgp/peer[id='pe1']"
const bp = (...ids: string[]) => ({ 'tailf-netconf:backpointer': ids, 'tailf-netconf:refcounter': ids.length })
const CLI = `devices { device xr-1 { config {
  hostname xr-1;
  interface GigabitEthernet 0/0/0/1 { description acme; }
  interface GigabitEthernet 0/0/0/2 { description globex; }
  router bgp 65000 { neighbor 198.51.100.2 { remote-as 65001; } }
} } }`
const META = { 'tailf-ncs:config': {
  'tailf-ned-cisco-ios-xr:hostname': 'xr-1',
  'tailf-ned-cisco-ios-xr:interface': { GigabitEthernet: [{ id: '0/0/0/1', '@': bp(A) }, { id: '0/0/0/2', '@': bp(B) }] },
  'tailf-ned-cisco-ios-xr:router': { bgp: [{ 'as-no': 65000, neighbor: [{ id: '198.51.100.2', '@': bp(C) }] }] },
} }

const code = () => screen.getByTestId('code') as HTMLTextAreaElement
const legend = () => screen.getByRole('region', { name: 'Service overlay' })

beforeEach(() => {
  localStorage.clear()
  api.nsoJsonRpc.mockResolvedValue([{ ok: true, result: { config: CLI }, error: null }])
  api.getNsoDeviceConfigMeta.mockResolvedValue(META)
  api.listNsoDeviceConfigSections.mockResolvedValue([
    { label: 'hostname', restconf: 'tailf-ned-cisco-ios-xr:hostname', base: [] },
    { label: 'interface', restconf: 'tailf-ned-cisco-ios-xr:interface', base: [] },
    { label: 'router', restconf: 'tailf-ned-cisco-ios-xr:router', base: [] },
  ])
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('NsoConfigPanel service overlay', () => {
  it('is off until asked for, and reads nothing extra', async () => {
    render(<NsoConfigPanel sourceId="s1" device={device} />)
    await waitFor(() => expect(code().value).toContain('set hostname xr-1'))
    expect(screen.getByRole('button', { name: 'Show service-owned config' })).toHaveAttribute('aria-pressed', 'false')
    expect(api.getNsoDeviceConfigMeta).not.toHaveBeenCalled()
  })

  it('shows which services own lines, grouped by service, with line counts', async () => {
    render(<NsoConfigPanel sourceId="s1" device={device} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show service-owned config' }))
    await waitFor(() => expect(api.getNsoDeviceConfigMeta).toHaveBeenCalledWith('s1', 'xr-1', undefined))
    const l3 = await within(legend()).findByRole('group', { name: /l3vpn/ })
    expect(l3).toHaveTextContent('2 instances')
    expect(l3).toHaveTextContent('2 lines')
    expect(within(legend()).getByRole('group', { name: /peer/ })).toHaveTextContent('1 line')
    expect(within(legend()).getByText(/3 of 4 lines are owned by 3 service instances/)).toBeInTheDocument()
  })

  it('can show only service-owned lines, and only one service', async () => {
    render(<NsoConfigPanel sourceId="s1" device={device} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show service-owned config' }))
    await within(legend()).findByRole('group', { name: /l3vpn/ })
    fireEvent.click(within(legend()).getByRole('checkbox', { name: 'Only owned lines' }))
    expect(code().value).not.toContain('hostname')
    fireEvent.click(within(legend()).getByRole('button', { name: 'Expand l3vpn' }))
    fireEvent.click(within(legend()).getByRole('button', { name: 'Only globex' }))
    expect(code().value).toBe('set interface GigabitEthernet 0/0/0/2 description globex')
    fireEvent.click(within(legend()).getByRole('button', { name: 'Show all services' }))
    expect(code().value.split('\n')).toHaveLength(3)
  })

  it('filters the services list', async () => {
    render(<NsoConfigPanel sourceId="s1" device={device} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show service-owned config' }))
    await within(legend()).findByRole('group', { name: /l3vpn/ })
    fireEvent.change(within(legend()).getByRole('searchbox', { name: 'Filter services' }), { target: { value: 'pe1' } })
    expect(within(legend()).queryByRole('group', { name: /l3vpn/ })).not.toBeInTheDocument()
    expect(within(legend()).getByRole('group', { name: /peer/ })).toBeInTheDocument()
  })

  it('opens on one service when asked from the Services tab', async () => {
    render(<NsoConfigPanel sourceId="s1" device={device} focusService={{ id: C, seq: 1 }} />)
    await within(await screen.findByRole('region', { name: 'Service overlay' })).findByRole('group', { name: /peer/ })
    fireEvent.click(within(legend()).getByRole('checkbox', { name: 'Only owned lines' }))
    expect(code().value).toBe('set router bgp 65000 neighbor 198.51.100.2 remote-as 65001')
  })

  it('works section by section on a large configuration', async () => {
    const big = `devices { device xr-1 { config {\n${Array.from({ length: 20_001 }, (_, i) => `  interface Loopback ${i} { description x; }`).join('\n')}\n} } }`
    api.nsoJsonRpc.mockResolvedValue([{ ok: true, result: { config: big }, error: null }])
    api.getNsoDeviceConfigMeta.mockResolvedValue({ 'tailf-ned-cisco-ios-xr:interface': { Loopback: [{ id: 5, '@': bp(A) }] } })
    render(<NsoConfigPanel sourceId="s1" device={device} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show service-owned config' }))
    expect(await within(legend()).findByText(/large configuration/i)).toBeInTheDocument()
    expect(api.getNsoDeviceConfigMeta).not.toHaveBeenCalled()
    fireEvent.click(await within(legend()).findByRole('button', { name: 'Overlay interface' }))
    await waitFor(() => expect(api.getNsoDeviceConfigMeta).toHaveBeenCalledWith('s1', 'xr-1', 'tailf-ned-cisco-ios-xr:interface'))
    expect(await within(legend()).findByRole('group', { name: /l3vpn/ })).toHaveTextContent('1 line')
  })

  it('lets the legend and the config be resized against each other', async () => {
    render(<NsoConfigPanel sourceId="s1" device={device} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show service-owned config' }))
    await within(legend()).findByRole('group', { name: /l3vpn/ })
    const handle = screen.getByRole('separator', { name: 'Resize the service legend' })
    const before = Number(handle.getAttribute('aria-valuenow'))
    fireEvent.keyDown(handle, { key: 'ArrowDown' })
    expect(Number(handle.getAttribute('aria-valuenow'))).toBe(before + 24)
    fireEvent.mouseDown(handle, { clientY: 300 })
    fireEvent.mouseMove(window, { clientY: 340 })
    fireEvent.mouseUp(window)
    expect(Number(handle.getAttribute('aria-valuenow'))).toBe(before + 24 + 40)
    expect(localStorage.getItem('nso.overlay.height')).toBe(String(before + 64))
  })

  it('says when owned nodes match no line', async () => {
    api.getNsoDeviceConfigMeta.mockResolvedValue({ 'tailf-ncs:config': { 'tailf-ned-cisco-ios-xr:policy': { set: [{ name: 'X', '@': bp(A) }] } } })
    render(<NsoConfigPanel sourceId="s1" device={device} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show service-owned config' }))
    expect(await within(legend()).findByText(/1 owned node matched no line/)).toBeInTheDocument()
    expect(within(legend()).getByText('policy set X')).toBeInTheDocument()
  })
})
