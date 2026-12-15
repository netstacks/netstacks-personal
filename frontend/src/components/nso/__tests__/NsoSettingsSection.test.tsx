import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({ listNsoSources: vi.fn(), updateNsoSource: vi.fn(), createNsoSource: vi.fn(), testNsoSource: vi.fn(), deleteNsoSource: vi.fn() }))
vi.mock('../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...api }))
const res = vi.hoisted(() => ({ listApiResources: vi.fn() }))
vi.mock('../../../api/quickActions', async (orig) => ({ ...(await orig<object>()), ...res }))
const prof = vi.hoisted(() => ({ listProfiles: vi.fn() }))
vi.mock('../../../api/profiles', async (orig) => ({ ...(await orig<object>()), ...prof }))
vi.mock('../../../hooks/useSettings', () => ({ useSettings: () => ({ settings: { 'integrations.nsoEnabled': true }, updateSetting: vi.fn() }) }))

import NsoSettingsSection from '../NsoSettingsSection'

beforeEach(() => {
  api.listNsoSources.mockResolvedValue([{ id: 's1', name: 'lab', api_resource_id: 'r1', created_at: '', updated_at: '' }])
  api.updateNsoSource.mockResolvedValue({})
  res.listApiResources.mockResolvedValue([{ id: 'r1', name: 'lab api', base_url: 'https://nso.example.net:8888' }])
  prof.listProfiles.mockResolvedValue([{ id: 'p1', name: 'NSO admin', username: 'admin' }])
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('NsoSettingsSection', () => {
  it("sets the NSO server's CLI address, login and Web UI, showing the defaults", async () => {
    render(<NsoSettingsSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const host = screen.getByLabelText('CLI host')
    await waitFor(() => expect(host).toHaveAttribute('placeholder', 'nso.example.net'))
    expect(screen.getByLabelText('CLI port')).toHaveAttribute('placeholder', '2024')
    expect(screen.getByLabelText('Web UI URL')).toHaveAttribute('placeholder', 'https://nso.example.net:8888/')
    fireEvent.change(host, { target: { value: '192.0.2.10' } })
    fireEvent.change(screen.getByLabelText('CLI port'), { target: { value: '22' } })
    await screen.findByRole('option', { name: /NSO admin/ })
    fireEvent.change(screen.getByLabelText('CLI login'), { target: { value: 'p1' } })
    fireEvent.change(screen.getByLabelText('Web UI URL'), { target: { value: 'https://webui.example.net/' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateNsoSource).toHaveBeenCalledWith('s1', {
      name: 'lab', api_resource_id: 'r1', cli_host: '192.0.2.10', cli_port: 22, cli_profile_id: 'p1', webui_url: 'https://webui.example.net/',
    }))
  })

  it('clears a value by saving it empty', async () => {
    api.listNsoSources.mockResolvedValue([{ id: 's1', name: 'lab', api_resource_id: 'r1', created_at: '', updated_at: '', cli_host: 'x.example.net', cli_port: 22 }])
    render(<NsoSettingsSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    expect(screen.getByLabelText('CLI host')).toHaveValue('x.example.net')
    fireEvent.change(screen.getByLabelText('CLI host'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('CLI port'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateNsoSource).toHaveBeenCalledWith('s1', expect.objectContaining({ cli_host: '', cli_port: 0 })))
  })
})
