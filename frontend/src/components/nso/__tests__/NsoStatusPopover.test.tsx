import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const nso = vi.hoisted(() => ({ listNsoSources: vi.fn(), testNsoSource: vi.fn() }))
const links = vi.hoisted(() => ({ listNsoLinks: vi.fn() }))
vi.mock('../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...nso }))
vi.mock('../../../api/nsoLinks', async (orig) => ({ ...(await orig<object>()), ...links }))

import NsoStatusPopover from '../NsoStatusPopover'
import { useNsoStatusStore } from '../../../stores/nsoStatusStore'
import { NSO_OPEN_EVENT } from '../nsoEvents'

const sources = [
  { id: 'a', name: 'lab', api_resource_id: 'r', created_at: '', updated_at: '' },
  { id: 'b', name: 'prod', api_resource_id: 'r', created_at: '', updated_at: '' },
]
const opened: unknown[] = []
const onOpen = (e: Event) => opened.push((e as CustomEvent).detail)

beforeEach(() => {
  opened.length = 0
  window.addEventListener(NSO_OPEN_EVENT, onOpen)
  useNsoStatusStore.setState({
    sources,
    servers: {
      a: { status: 'ok', version: '6.7.2', message: null, checkedAt: 1, deviceCount: 369 },
      b: { status: 'unknown', version: null, message: null, checkedAt: null, deviceCount: null },
    },
  })
  links.listNsoLinks.mockResolvedValue([])
  nso.testNsoSource.mockResolvedValue({ success: false, message: 'down', version: null })
})
afterEach(() => {
  window.removeEventListener(NSO_OPEN_EVENT, onOpen)
  cleanup()
  vi.clearAllMocks()
})

describe('NsoStatusPopover', () => {
  it('shows one row per NSO server', () => {
    render(<NsoStatusPopover onClose={() => {}} onManage={() => {}} />)
    const rows = screen.getAllByTestId('nso-status-row')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('lab')
    expect(rows[0]).toHaveTextContent('6.7.2')
    expect(rows[0]).toHaveTextContent('369 devices')
  })

  it('Test re-checks a server and updates its dot', async () => {
    render(<NsoStatusPopover onClose={() => {}} onManage={() => {}} />)
    const prod = screen.getAllByTestId('nso-status-row')[1]
    fireEvent.click(within(prod).getByRole('button', { name: 'Test' }))
    expect(nso.testNsoSource).toHaveBeenCalledWith('b')
    await waitFor(() => expect(within(prod).getByTestId('nso-status-dot')).toHaveClass('failed'))
  })

  it('shows the active session link only when there is one', async () => {
    const { unmount } = render(<NsoStatusPopover activeSessionId="s1" onClose={() => {}} onManage={() => {}} />)
    await waitFor(() => expect(links.listNsoLinks).toHaveBeenCalledWith({ sessionId: 's1' }))
    expect(screen.queryByRole('button', { name: 'Show device in NSO' })).not.toBeInTheDocument()
    unmount()
    links.listNsoLinks.mockResolvedValue([{ id: 'l', session_id: 's1', nso_source_id: 'a', nso_device_name: 'xr-1', link_method: 'manual', created_at: '', updated_at: '' }])
    render(<NsoStatusPopover activeSessionId="s1" onClose={() => {}} onManage={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show device in NSO' }))
    expect(opened.at(-1)).toEqual({ sourceId: 'a', view: 'devices', deviceName: 'xr-1' })
  })
})
