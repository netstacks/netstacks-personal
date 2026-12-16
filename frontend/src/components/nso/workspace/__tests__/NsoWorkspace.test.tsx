import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react'

const api = vi.hoisted(() => ({
  testNsoSource: vi.fn(),
  listNsoSources: vi.fn(),
  listNsoServicePoints: vi.fn(),
  nsoModuleResolver: vi.fn(),
  getNsoModel: vi.fn(),
  listNsoDevices: vi.fn(),
  listNsoYangModules: vi.fn(),
  listNsoDataRoots: vi.fn(),
  getNsoModuleRoots: vi.fn(),
}))
vi.mock('../../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...api }))
const res = vi.hoisted(() => ({ listApiResources: vi.fn() }))
vi.mock('../../../../api/quickActions', async (orig) => ({ ...(await orig<object>()), ...res }))
const ext = vi.hoisted(() => ({ openExternalUrl: vi.fn() }))
vi.mock('../../../../lib/openExternal', () => ext)

import NsoWorkspace from '../NsoWorkspace'
import { clearNsoViewCache } from '../../nsoViewCache'

beforeEach(() => {
  clearNsoViewCache()
  api.testNsoSource.mockResolvedValue({ success: true, message: 'Connection successful', version: '6.7.2' })
  api.listNsoSources.mockResolvedValue([{ id: 'src1', name: 'lab', api_resource_id: 'r', created_at: '', updated_at: '' }])
  res.listApiResources.mockResolvedValue([{ id: 'r', name: 'lab api', base_url: 'https://nso.example.net:8888' }])
  api.listNsoServicePoints.mockResolvedValue([{ path: '/l3vpn:vpn/l3vpn', keys: ['name'], description: 'L3VPN' }])
  api.nsoModuleResolver.mockResolvedValue((p: string) => p)
  api.getNsoModel.mockResolvedValue({ schema: { data: { kind: 'list', name: 'l3vpn', qname: 'l3vpn:l3vpn', key: ['name'], children: [{ kind: 'key', name: 'name', qname: 'l3vpn:name', type: { name: 'string', primitive: true } }] } }, instances: [] })
  api.listNsoDevices.mockResolvedValue([])
  api.listNsoYangModules.mockResolvedValue([{ name: 'tailf-ncs', namespace: 'http://tail-f.com/ns/ncs' }])
  api.listNsoDataRoots.mockResolvedValue([{ name: 'devices', module: 'tailf-ncs', keypath: '/ncs:devices' }])
  api.getNsoModuleRoots.mockResolvedValue({ data: { kind: 'module', children: [] } })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('NsoWorkspace', () => {
  it('shows the NSO version and its sections', async () => {
    const onTitleChange = vi.fn()
    render(<NsoWorkspace sourceId="src1" onTitleChange={onTitleChange} />)
    expect(await screen.findByText(/NSO 6\.7\.2/)).toBeInTheDocument()
    for (const name of ['Devices', 'Services', 'Explorer', 'Transaction']) {
      expect(screen.getByRole('tab', { name: new RegExp(name) })).toBeInTheDocument()
    }
    await waitFor(() => expect(onTitleChange).toHaveBeenCalledWith('NSO: lab'))
  })

  it('opens the Transaction section with its payload box', async () => {
    render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} />)
    fireEvent.click(await screen.findByRole('tab', { name: /Transaction/ }))
    expect(await screen.findByRole('textbox', { name: 'Transaction payload' })).toBeInTheDocument()
  })

  it('shows a banner when the server test fails', async () => {
    api.testNsoSource.mockResolvedValue({ success: false, message: 'NSO rejected the username or password', version: null })
    render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('NSO rejected the username or password')
  })

  it('applies focus and re-applies it when focusSeq changes', async () => {
    const { rerender } = render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} focus={{ section: 'services', focusSeq: 1 }} />)
    await waitFor(() => expect(screen.getByRole('tab', { name: /Services/ })).toHaveAttribute('aria-selected', 'true'))
    fireEvent.click(screen.getByRole('tab', { name: /Devices/ }))
    expect(screen.getByRole('tab', { name: /Devices/ })).toHaveAttribute('aria-selected', 'true')
    rerender(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} focus={{ section: 'services', focusSeq: 2 }} />)
    await waitFor(() => expect(screen.getByRole('tab', { name: /Services/ })).toHaveAttribute('aria-selected', 'true'))
  })

  it('opens a service path from focus in the editor', async () => {
    render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} focus={{ section: 'services', servicePath: '/l3vpn:vpn/l3vpn', focusSeq: 1 }} />)
    await waitFor(() => expect(api.getNsoModel).toHaveBeenCalledWith('src1', '/l3vpn:vpn/l3vpn', expect.anything()))
  })

  it('serviceMode create opens an empty create form for the service', async () => {
    render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} focus={{ section: 'services', servicePath: '/l3vpn:vpn/l3vpn', serviceMode: 'create', focusSeq: 1 }} />)
    expect(await screen.findByTestId('nso-editor-create')).toBeInTheDocument()
  })

  it('starts the Explorer at the data NSO holds', async () => {
    render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} focus={{ section: 'explorer', focusSeq: 1 }} />)
    expect(await screen.findByRole('button', { name: /^devices/ })).toBeInTheDocument()
  })

  const r1 = { name: 'r1', address: '10.0.0.1', port: 22, authgroup: null, description: null, nedType: 'cli', nedId: null, nedKey: null, cliProtocol: null, adminState: null }

  it('switching sections keeps what was loaded instead of starting empty', async () => {
    api.listNsoDevices.mockResolvedValue([r1])
    render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} />)
    await screen.findByRole('button', { name: /^r1\b/ })
    fireEvent.click(screen.getByRole('tab', { name: /Services/ }))
    await screen.findByText('/l3vpn:vpn/l3vpn')
    fireEvent.click(screen.getByRole('tab', { name: /Devices/ }))
    expect(screen.getByRole('button', { name: /^r1\b/ })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: /Services/ }))
    expect(screen.getByText('/l3vpn:vpn/l3vpn')).toBeVisible()
    expect(api.listNsoDevices).toHaveBeenCalledTimes(1)
    expect(api.listNsoServicePoints).toHaveBeenCalledTimes(1)
  })

  it('a remounted tab shows the last device list straight away, without refetching', async () => {
    api.listNsoDevices.mockResolvedValue([r1])
    render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} />)
    await screen.findByRole('button', { name: /^r1\b/ })
    cleanup()
    render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} />)
    expect(screen.getByRole('button', { name: /^r1\b/ })).toBeInTheDocument()
    expect(api.listNsoDevices).toHaveBeenCalledTimes(1)
  })

  it('Refresh still refetches', async () => {
    api.listNsoDevices.mockResolvedValue([r1])
    render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} />)
    await screen.findByRole('button', { name: /^r1\b/ })
    fireEvent.click(screen.getAllByRole('button', { name: /Refresh/ })[0])
    await waitFor(() => expect(api.listNsoDevices).toHaveBeenCalledTimes(2))
  })

  it('switches to another NSO server from the header', async () => {
    api.listNsoSources.mockResolvedValue([
      { id: 'src1', name: 'lab', api_resource_id: 'r', created_at: '', updated_at: '' },
      { id: 'src2', name: 'prod', api_resource_id: 'r', created_at: '', updated_at: '' },
    ])
    const onSourceChange = vi.fn()
    render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} onSourceChange={onSourceChange} />)
    const picker = await screen.findByRole('combobox', { name: 'NSO server' })
    expect(picker).toHaveValue('src1')
    fireEvent.click(screen.getByRole('tab', { name: /Services/ }))
    fireEvent.change(picker, { target: { value: 'src2' } })
    expect(onSourceChange).toHaveBeenCalledWith('src2', 'services')
  })

  it('shows no server picker when there is only one server', async () => {
    render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} onSourceChange={() => {}} />)
    await screen.findByText(/NSO 6\.7\.2/)
    expect(screen.queryByRole('combobox', { name: 'NSO server' })).not.toBeInTheDocument()
  })

  it('moves between sections with the arrow keys', async () => {
    render(<NsoWorkspace sourceId="src1" />)
    const devices = await screen.findByRole('tab', { name: /Devices/ })
    fireEvent.keyDown(devices, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: /Services/ })).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(screen.getByRole('tab', { name: /Services/ }), { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: /Devices/ })).toHaveAttribute('aria-selected', 'true')
  })

  it("opens an SSH session to the NSO server's CLI from the header", async () => {
    const seen = vi.fn()
    window.addEventListener('netstacks:quick-connect', seen as EventListener)
    render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} />)
    const btn = await screen.findByRole('button', { name: 'NSO CLI (SSH)' })
    await waitFor(() => expect(btn).toBeEnabled())
    expect(btn.getAttribute('title')).toMatch(/nso\.example\.net:2024/)
    fireEvent.click(btn)
    expect((seen.mock.calls[0][0] as CustomEvent).detail).toEqual({ host: 'nso.example.net', port: 2024, profileId: null, title: 'NSO CLI: lab' })
    window.removeEventListener('netstacks:quick-connect', seen as EventListener)
  })

  it('uses the CLI address and Web UI set on the NSO server', async () => {
    api.listNsoSources.mockResolvedValue([{ id: 'src1', name: 'lab', api_resource_id: 'r', created_at: '', updated_at: '', cli_host: '192.0.2.10', cli_port: 22, cli_profile_id: 'p1', webui_url: 'https://webui.example.net/' }])
    const seen = vi.fn()
    window.addEventListener('netstacks:quick-connect', seen as EventListener)
    render(<NsoWorkspace sourceId="src1" onTitleChange={() => {}} />)
    const cli = await screen.findByRole('button', { name: 'NSO CLI (SSH)' })
    await waitFor(() => expect(cli.getAttribute('title')).toMatch(/192\.0\.2\.10:22/))
    fireEvent.click(cli)
    expect((seen.mock.calls[0][0] as CustomEvent).detail).toMatchObject({ host: '192.0.2.10', port: 22, profileId: 'p1' })
    fireEvent.click(screen.getByRole('button', { name: 'NSO Web UI' }))
    expect(ext.openExternalUrl).toHaveBeenCalledWith('https://webui.example.net/')
    window.removeEventListener('netstacks:quick-connect', seen as EventListener)
  })
})
