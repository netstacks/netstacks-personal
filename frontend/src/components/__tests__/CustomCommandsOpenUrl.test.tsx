import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({
  listCustomCommands: vi.fn(), createCustomCommand: vi.fn(), updateCustomCommand: vi.fn(), deleteCustomCommand: vi.fn(),
  listSources: vi.fn(),
}))
vi.mock('../../api/customCommands', () => ({
  listCustomCommands: api.listCustomCommands, createCustomCommand: api.createCustomCommand,
  updateCustomCommand: api.updateCustomCommand, deleteCustomCommand: api.deleteCustomCommand,
}))
vi.mock('../../api/quickActions', () => ({ listQuickActions: vi.fn(async () => []) }))
vi.mock('../../api/scripts', () => ({ listScripts: vi.fn(async () => []), analyzeScript: vi.fn() }))
vi.mock('../../api/enrichment', () => ({ listSources: api.listSources }))

import CustomCommandsSettingsTab from '../CustomCommandsSettingsTab'

beforeEach(() => {
  api.listCustomCommands.mockResolvedValue([])
  api.createCustomCommand.mockImplementation(async (c: object) => ({ id: 'n1', enabled: true, detection_types: null, sort_order: 0, created_at: '', quick_action_id: null, quick_action_variable: null, script_id: null, show_in_force_click: false, ...c }))
  api.listSources.mockResolvedValue([
    { id: 'a', name: 'netbox_ip', description: 'NetBox IP address assignment', kind: 'api_resource' },
    { id: 'b', name: 'dns_ptr', description: 'Reverse DNS', kind: 'builtin' },
  ])
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('Custom actions: Open URL', () => {
  it('saves an Open URL action with its URL template', async () => {
    render(<CustomCommandsSettingsTab />)
    fireEvent.click(await screen.findByRole('button', { name: '+ New action' }))
    fireEvent.change(screen.getByPlaceholderText(/Ping Google DNS/), { target: { value: 'Open in NetBox' } })
    fireEvent.click(screen.getByRole('button', { name: 'Open URL' }))
    fireEvent.change(screen.getByLabelText('URL'), { target: { value: '{netbox_ip.display_url}' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.createCustomCommand).toHaveBeenCalled())
    expect(api.createCustomCommand.mock.calls[0][0]).toMatchObject({
      name: 'Open in NetBox', action_type: 'url', command: '{netbox_ip.display_url}', quick_action_id: null, script_id: null,
    })
  })

  it('lists the enrichment sources a URL can read from', async () => {
    render(<CustomCommandsSettingsTab />)
    fireEvent.click(await screen.findByRole('button', { name: '+ New action' }))
    fireEvent.click(screen.getByRole('button', { name: 'Open URL' }))
    expect(await screen.findByText('netbox_ip')).toBeInTheDocument()
    expect(screen.getByText('dns_ptr')).toBeInTheDocument()
  })

  it('rejects a URL that is not http(s) or a lookup', async () => {
    render(<CustomCommandsSettingsTab />)
    fireEvent.click(await screen.findByRole('button', { name: '+ New action' }))
    fireEvent.change(screen.getByPlaceholderText(/Ping Google DNS/), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Open URL' }))
    fireEvent.change(screen.getByLabelText('URL'), { target: { value: 'file:///etc/passwd' } })
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})

describe('Custom actions: types that need another feature', () => {
  const saved = { id: 's1', name: 'Run audit', command: '', detection_types: null, enabled: true, sort_order: 0, created_at: '', action_type: 'script', script_id: 'sc1', quick_action_id: null, quick_action_variable: null, show_in_force_click: false }

  it('action types follow apis and scripts; a saved script action shows Unavailable', async () => {
    const { setFeaturesForTests } = await import('../../features/store')
    api.listCustomCommands.mockResolvedValue([saved])
    setFeaturesForTests({ custom_actions: true })
    const { unmount } = render(<CustomCommandsSettingsTab />)
    expect(await screen.findByText('Unavailable')).toBeInTheDocument()
    expect(screen.getByText('Turn on Python scripts in Settings → Features to use this action')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '+ New action' }))
    expect(screen.queryByRole('button', { name: 'Script' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'API Quick Action' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Open URL' })).toBeInTheDocument()
    unmount()

    setFeaturesForTests({ custom_actions: true, scripts: true, apis: true })
    render(<CustomCommandsSettingsTab />)
    await screen.findByText('Run audit')
    expect(screen.queryByText('Unavailable')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '+ New action' }))
    expect(screen.getByRole('button', { name: 'Script' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'API Quick Action' })).toBeInTheDocument()
  })
})
