import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'

const api = vi.hoisted(() => ({
  listNsoSources: vi.fn(),
  listNsoServicePoints: vi.fn(),
  listNsoInstances: vi.fn(),
}))
vi.mock('../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...api }))

import NsoServicesPanel from '../NsoServicesPanel'
import { useNsoStatusStore } from '../../../stores/nsoStatusStore'
import { NSO_OPEN_EVENT, notifyNsoServicesChanged, type NsoOpenRequest } from '../nsoEvents'

const opened: NsoOpenRequest[] = []
const onOpen = (e: Event) => opened.push((e as CustomEvent<NsoOpenRequest>).detail)

beforeEach(() => {
  opened.length = 0
  window.addEventListener(NSO_OPEN_EVENT, onOpen)
  localStorage.clear()
  api.listNsoSources.mockResolvedValue([{ id: 'src1', name: 'lab', api_resource_id: 'r', created_at: '', updated_at: '' }])
  api.listNsoServicePoints.mockResolvedValue([
    { path: '/l3vpn:vpn/l3vpn', keys: ['name'], description: 'L3VPN service' },
    { path: '/qos:qos', keys: [], description: 'QoS settings' },
  ])
  api.listNsoInstances.mockResolvedValue([['acme'], ['beta']])
})

afterEach(() => {
  window.removeEventListener(NSO_OPEN_EVENT, onOpen)
  cleanup()
  vi.clearAllMocks()
})

const expand = (name: string) => fireEvent.click(screen.getByRole('button', { name: `Expand ${name}` }))

describe('NsoServicesPanel', () => {
  it('renders one node per service point', async () => {
    render(<NsoServicesPanel />)
    expect(await screen.findByText('l3vpn')).toBeInTheDocument()
    expect(screen.getByText('qos')).toBeInTheDocument()
  })

  it('loads instances once on expand and shows the count', async () => {
    render(<NsoServicesPanel />)
    await screen.findByText('l3vpn')
    expand('l3vpn')
    expect(await screen.findByText('acme')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse l3vpn' }))
    expand('l3vpn')
    expect(api.listNsoInstances).toHaveBeenCalledTimes(1)
    expect(api.listNsoInstances).toHaveBeenCalledWith('src1', '/l3vpn:vpn/l3vpn')
  })

  it('filters by service name and loaded instance key', async () => {
    render(<NsoServicesPanel />)
    await screen.findByText('l3vpn')
    expand('l3vpn')
    await screen.findByText('acme')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter services' }), { target: { value: 'bet' } })
    expect(screen.getByText('beta')).toBeInTheDocument()
    expect(screen.queryByText('acme')).not.toBeInTheDocument()
    expect(screen.queryByText('qos')).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter services' }), { target: { value: 'qo' } })
    expect(screen.getByText('qos')).toBeInTheDocument()
  })

  it('opens an instance and a service in the NSO tab', async () => {
    render(<NsoServicesPanel />)
    await screen.findByText('l3vpn')
    expand('l3vpn')
    fireEvent.click(await screen.findByText('acme'))
    expect(opened.at(-1)).toEqual({ sourceId: 'src1', view: 'services', servicePath: '/l3vpn:vpn/l3vpn{acme}' })
    fireEvent.click(screen.getByText('qos'))
    expect(opened.at(-1)).toEqual({ sourceId: 'src1', view: 'services', servicePath: '/qos:qos' })
  })

  it('New instance opens an empty create form', async () => {
    render(<NsoServicesPanel />)
    await screen.findByText('l3vpn')
    fireEvent.click(screen.getByRole('button', { name: 'New l3vpn instance' }))
    expect(opened.at(-1)).toEqual({ sourceId: 'src1', view: 'services', servicePath: '/l3vpn:vpn/l3vpn', serviceMode: 'create' })
  })

  it('a services-changed event clears the instance cache', async () => {
    render(<NsoServicesPanel />)
    await screen.findByText('l3vpn')
    expand('l3vpn')
    await screen.findByText('acme')
    act(() => notifyNsoServicesChanged())
    await waitFor(() => expect(api.listNsoInstances).toHaveBeenCalledTimes(2))
  })

  it('shows a server error with Retry', async () => {
    api.listNsoServicePoints.mockRejectedValueOnce(new Error('NSO login failed: bad password'))
    render(<NsoServicesPanel />)
    expect(await screen.findByText(/bad password/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('l3vpn')).toBeInTheDocument()
  })

  it('Refresh does not leave an expanded service blank', async () => {
    render(<NsoServicesPanel />)
    await screen.findByText('l3vpn')
    expand('l3vpn')
    await screen.findByText('acme')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await screen.findByText('l3vpn')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Collapse l3vpn' }) === null || screen.queryByText('acme') !== null).toBe(true))
  })

  it('follows the NSO server of the active NSO tab', async () => {
    api.listNsoSources.mockResolvedValue([
      { id: 'src1', name: 'lab', api_resource_id: 'r', created_at: '', updated_at: '' },
      { id: 'src2', name: 'prod', api_resource_id: 'r', created_at: '', updated_at: '' },
    ])
    render(<NsoServicesPanel />)
    const picker = await screen.findByRole('combobox')
    await waitFor(() => expect(picker).toHaveValue('src1'))
    act(() => useNsoStatusStore.getState().setActiveSource('src2'))
    await waitFor(() => expect(picker).toHaveValue('src2'))
    act(() => useNsoStatusStore.getState().setActiveSource(null))
  })

  it('says so when the filter matches nothing', async () => {
    render(<NsoServicesPanel />)
    await screen.findByText('l3vpn')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter services' }), { target: { value: 'zzzz' } })
    expect(screen.getByText(/No service or instance matches/)).toBeInTheDocument()
  })
})
