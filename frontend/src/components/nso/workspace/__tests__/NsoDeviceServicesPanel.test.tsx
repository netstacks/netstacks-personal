import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'

const ev = vi.hoisted(() => ({ openNso: vi.fn() }))
vi.mock('../../nsoEvents', async (orig) => ({ ...(await orig<object>()), ...ev }))

const api = vi.hoisted(() => ({ getNsoDeviceConfigMeta: vi.fn() }))
vi.mock('../../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...api }))

import NsoDeviceServicesPanel from '../NsoDeviceServicesPanel'

const services = [
  "/l3vpn:vpn/l3vpn[name='acme-003']",
  "/l3vpn:vpn/l3vpn[name='acme-001']",
  "/rfs-bgp:bgp/peer[id='pe1']",
]
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('NsoDeviceServicesPanel', () => {
  it('groups the services a device is part of by service, with counts', () => {
    render(<NsoDeviceServicesPanel sourceId="s1" services={services} />)
    const l3 = screen.getByRole('group', { name: /l3vpn/ })
    expect(within(l3).getByText('2')).toBeInTheDocument()
    expect(within(l3).getAllByRole('button', { name: /^acme-00/ }).map(b => b.textContent)).toEqual(['acme-001', 'acme-003'])
    expect(screen.getByRole('group', { name: /peer/ })).toBeInTheDocument()
  })

  it('opens an instance in the Services section', () => {
    render(<NsoDeviceServicesPanel sourceId="s1" services={services} />)
    fireEvent.click(screen.getByRole('button', { name: 'acme-001' }))
    expect(ev.openNso).toHaveBeenCalledWith({ sourceId: 's1', view: 'services', servicePath: '/l3vpn:vpn/l3vpn{acme-001}' })
  })

  it('shows the config each service owns on this device when asked', () => {
    const onShowInConfig = vi.fn()
    render(<NsoDeviceServicesPanel sourceId="s1" services={services} onShowInConfig={onShowInConfig} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show acme-001 in config' }))
    expect(onShowInConfig).toHaveBeenCalledWith("/l3vpn:vpn/l3vpn[name='acme-001']")
  })

  it("finds the services in the config when NSO's service list is empty", async () => {
    api.getNsoDeviceConfigMeta.mockResolvedValue({ 'tailf-ncs:config': { 'x:a': { b: [{ id: 1, '@': { 'tailf_netconf:backpointer': '[ /svc-a:svc-a{one} /svc-b:svc-b{two} ]' } }] } } })
    render(<NsoDeviceServicesPanel sourceId="s1" device="xr-1" services={[]} />)
    expect(screen.queryByText(/No NSO service configures/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Look in the configuration' }))
    expect(await screen.findByRole('group', { name: /svc-a/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /svc-b/ })).toBeInTheDocument()
    expect(api.getNsoDeviceConfigMeta).toHaveBeenCalledWith('s1', 'xr-1')
    expect(screen.getByText(/from the configuration's ownership data/i)).toBeInTheDocument()
  })

  it('says so when the configuration has no service-owned data either', async () => {
    api.getNsoDeviceConfigMeta.mockResolvedValue({ 'tailf-ncs:config': { 'x:a': { b: 1 } } })
    render(<NsoDeviceServicesPanel sourceId="s1" device="xr-1" services={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Look in the configuration' }))
    expect(await screen.findByText(/No NSO service owns any of this device's configuration/)).toBeInTheDocument()
  })
})
