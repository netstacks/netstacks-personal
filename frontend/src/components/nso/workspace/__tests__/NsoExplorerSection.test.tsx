import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const api = vi.hoisted(() => ({
  listNsoYangModules: vi.fn(),
  getNsoModuleRoots: vi.fn(),
  listNsoDataRoots: vi.fn(),
  getNsoNode: vi.fn(),
  queryNsoList: vi.fn(),
  showNsoConfig: vi.fn(),
  nsoModuleResolver: vi.fn(),
}))
vi.mock('../../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...api }))
vi.mock('@monaco-editor/react', () => ({
  default: ({ value, language }: { value: string; language: string }) => <textarea data-testid="code" data-language={language} value={value} onChange={() => {}} />,
}))
vi.mock('../../NsoServicesView', () => ({ default: (p: { focusPath?: string; focusCreate?: boolean }) => <div data-testid="editor">{p.focusCreate ? 'new ' : ''}{p.focusPath}</div> }))
vi.mock('../../NsoActionRunner', () => ({ default: (p: { actions: { name: string }[] }) => <div data-testid="actions">{p.actions.map(a => a.name).join(',')}</div> }))

import NsoExplorerSection from '../NsoExplorerSection'
import { clearNsoViewCache } from '../../nsoViewCache'

const nodes: Record<string, unknown> = {
  '/ncs:devices': { data: { kind: 'container', name: 'devices', qname: 'ncs:devices', info: 'The managed devices', children: [
    { kind: 'container', name: 'global-settings', qname: 'ncs:global-settings' },
    { kind: 'list', name: 'device', qname: 'ncs:device', key: ['name'] },
    { kind: 'action', name: 'check-sync', qname: 'ncs:check-sync' },
  ] } },
  '/ncs:devices/ncs:global-settings': { data: { kind: 'container', name: 'global-settings', qname: 'ncs:global-settings', children: [
    { kind: 'leaf', name: 'connect-timeout', qname: 'ncs:connect-timeout', value: '30' },
    { kind: 'leaf', name: 'read-timeout', qname: 'ncs:read-timeout', default: '20' },
  ] } },
  '/ncs:devices/ncs:device': { data: { kind: 'list', name: 'device', qname: 'ncs:device', key: ['name'], children: [
    { kind: 'key', name: 'name', qname: 'ncs:name' },
    { kind: 'leaf', name: 'address', qname: 'ncs:address' },
  ] } },
  '/ncs:devices/ncs:device{xr-1}': { data: { kind: 'list', name: 'device', qname: 'ncs:device', key: ['name'], children: [
    { kind: 'key', name: 'name', qname: 'ncs:name', value: 'xr-1' },
    { kind: 'leaf', name: 'address', qname: 'ncs:address', value: '192.0.2.11' },
  ] } },
}

beforeEach(() => {
  clearNsoViewCache()
  localStorage.clear()
  api.listNsoDataRoots.mockResolvedValue([
    { name: 'devices', module: 'tailf-ncs', keypath: '/ncs:devices' },
    { name: 'services', module: 'tailf-ncs', keypath: '/ncs:services' },
  ])
  api.getNsoNode.mockImplementation(async (_s: string, kp: string) => {
    if (nodes[kp]) return nodes[kp]
    throw new Error(`NSO has nothing at ${kp}.`)
  })
  api.queryNsoList.mockResolvedValue({ rows: [['xr-1', '192.0.2.11'], ['junos-1', '192.0.2.12']], total: 2 })
  api.showNsoConfig.mockResolvedValue('<config><devices/></config>')
  api.listNsoYangModules.mockResolvedValue([{ name: 'rfs-infra', namespace: 'urn:infra' }, { name: 'tailf-ncs', namespace: 'urn:ncs' }])
  api.getNsoModuleRoots.mockResolvedValue({ meta: {}, data: { kind: 'module', children: [] } })
  api.nsoModuleResolver.mockResolvedValue((p: string) => p)
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

const view = () => screen.getByTestId('nso-node-view')

describe('NsoExplorerSection', () => {
  it('starts at the data NSO holds, like the web UI config editor', async () => {
    render(<NsoExplorerSection sourceId="s1" refreshSeq={0} />)
    expect(await screen.findByRole('button', { name: /^devices/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^services/ })).toBeInTheDocument()
  })

  it('opens a node with a breadcrumb, its children and its actions', async () => {
    render(<NsoExplorerSection sourceId="s1" refreshSeq={0} />)
    fireEvent.click(await screen.findByRole('button', { name: /^devices/ }))
    await waitFor(() => expect(within(view()).getByText('The managed devices')).toBeInTheDocument())
    expect(within(view()).getByRole('navigation', { name: 'Path' })).toHaveTextContent('devices')
    expect(within(view()).getByRole('button', { name: /^Open global-settings/ })).toBeInTheDocument()
    expect(within(view()).getByRole('button', { name: /^Open device/ })).toBeInTheDocument()
    expect(within(view()).getByTestId('actions')).toHaveTextContent('check-sync')
    expect(screen.getByRole('textbox', { name: 'Model path' })).toHaveValue('/ncs:devices')
  })

  it('shows leaf values, and marks defaults', async () => {
    render(<NsoExplorerSection sourceId="s1" refreshSeq={0} />)
    fireEvent.click(await screen.findByRole('button', { name: /^devices/ }))
    fireEvent.click(await within(view()).findByRole('button', { name: /^Open global-settings/ }))
    const row = await within(view()).findByRole('row', { name: /connect-timeout/ })
    expect(row).toHaveTextContent('30')
    expect(within(view()).getByRole('row', { name: /read-timeout/ })).toHaveTextContent(/20\s*default/)
  })

  it('shows a list as a table of entries and opens one', async () => {
    render(<NsoExplorerSection sourceId="s1" refreshSeq={0} />)
    fireEvent.click(await screen.findByRole('button', { name: /^devices/ }))
    fireEvent.click(await within(view()).findByRole('button', { name: /^Open device/ }))
    const row = await within(view()).findByRole('row', { name: /junos-1/ })
    expect(api.queryNsoList).toHaveBeenCalledWith('s1', '/ncs:devices/ncs:device', ['name', 'address'], 1, 100)
    expect(within(view()).getByText(/2 entries/)).toBeInTheDocument()
    fireEvent.click(within(view()).getByRole('row', { name: /xr-1/ }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Model path' })).toHaveValue('/ncs:devices/ncs:device{xr-1}'))
    expect(await within(view()).findByRole('row', { name: /address/ })).toHaveTextContent('192.0.2.11')
    expect(row).toBeTruthy()
  })

  it('filters list entries', async () => {
    render(<NsoExplorerSection sourceId="s1" refreshSeq={0} />)
    fireEvent.click(await screen.findByRole('button', { name: /^devices/ }))
    fireEvent.click(await within(view()).findByRole('button', { name: /^Open device/ }))
    await within(view()).findByRole('row', { name: /junos-1/ })
    fireEvent.change(within(view()).getByRole('searchbox', { name: 'Filter entries' }), { target: { value: 'junos' } })
    expect(within(view()).queryByRole('row', { name: /xr-1/ })).not.toBeInTheDocument()
  })

  it('says so inline when a typed path is not in NSO', async () => {
    render(<NsoExplorerSection sourceId="s1" refreshSeq={0} />)
    const input = await screen.findByRole('textbox', { name: 'Model path' })
    fireEvent.change(input, { target: { value: '/ncs:nope' } })
    fireEvent.submit(input.closest('form')!)
    expect(await screen.findByRole('alert')).toHaveTextContent('NSO has nothing at /ncs:nope.')
  })

  it('shows the configuration under a node as formatted XML', async () => {
    render(<NsoExplorerSection sourceId="s1" refreshSeq={0} />)
    fireEvent.click(await screen.findByRole('button', { name: /^devices/ }))
    await within(view()).findByText('The managed devices')
    fireEvent.click(within(view()).getByRole('radio', { name: 'XML' }))
    await waitFor(() => expect(api.showNsoConfig).toHaveBeenCalledWith('s1', '/ncs:devices', 'xml'))
    await waitFor(() => expect((within(view()).getByTestId('code') as HTMLTextAreaElement).value).toContain('<config>\n'))
  })

  it('opens the editor for a node, and a create form for a list', async () => {
    render(<NsoExplorerSection sourceId="s1" refreshSeq={0} />)
    fireEvent.click(await screen.findByRole('button', { name: /^devices/ }))
    fireEvent.click(await within(view()).findByRole('button', { name: /^Open device/ }))
    fireEvent.click(await within(view()).findByRole('button', { name: '+ New entry' }))
    expect(screen.getByTestId('editor')).toHaveTextContent('new /ncs:devices/ncs:device')
  })

  it('still browses YANG modules, without marking rows active when nothing is open', async () => {
    render(<NsoExplorerSection sourceId="s1" refreshSeq={0} />)
    fireEvent.click(await screen.findByRole('radio', { name: 'YANG modules' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Expand rfs-infra' }))
    expect(await screen.findByText(/only adds to other models or defines types/)).toBeInTheDocument()
    expect(document.querySelectorAll('.nso-tree-row.is-active')).toHaveLength(0)
  })

  it('keeps the path box out of the scrolling tree', async () => {
    render(<NsoExplorerSection sourceId="s1" refreshSeq={0} />)
    const row = await screen.findByRole('button', { name: /^devices/ })
    expect(row.closest('.nso-pane-scroll')).not.toBeNull()
    expect(screen.getByRole('textbox', { name: 'Model path' }).closest('.nso-pane-scroll')).toBeNull()
  })

  it('expands a child container in place, without leaving the page', async () => {
    render(<NsoExplorerSection sourceId="s1" refreshSeq={0} />)
    fireEvent.click(await screen.findByRole('button', { name: /^devices/ }))
    fireEvent.click(await within(view()).findByRole('button', { name: 'Expand global-settings' }))
    expect(await within(view()).findByRole('row', { name: /connect-timeout/ })).toHaveTextContent('30')
    expect(screen.getByRole('textbox', { name: 'Model path' })).toHaveValue('/ncs:devices')
    expect(within(view()).getByRole('button', { name: 'Collapse global-settings' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('expands a child list in place as its entries', async () => {
    render(<NsoExplorerSection sourceId="s1" refreshSeq={0} />)
    fireEvent.click(await screen.findByRole('button', { name: /^devices/ }))
    fireEvent.click(await within(view()).findByRole('button', { name: 'Expand device' }))
    expect(await within(view()).findByRole('row', { name: /junos-1/ })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Model path' })).toHaveValue('/ncs:devices')
  })
})
