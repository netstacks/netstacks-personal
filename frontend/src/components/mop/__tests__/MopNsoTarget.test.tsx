import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import MopNsoTarget from '../MopNsoTarget'
import type { Session } from '../../../api/sessions'

const enabled = { on: true }
vi.mock('../../../hooks/useNsoEnabled', () => ({ useNsoEnabled: () => enabled.on }))

const listNsoSources = vi.fn()
const listNsoDevices = vi.fn()
vi.mock('../../../api/nso', async () => {
  const actual = await vi.importActual<typeof import('../../../api/nso')>('../../../api/nso')
  return {
    ...actual,
    listNsoSources: () => listNsoSources(),
    listNsoDevices: (id: string) => listNsoDevices(id),
  }
})

const dev = (name: string, address: string) => ({
  name, address, port: null, authgroup: null, description: null,
  nedType: 'cli', nedId: null, nedKey: null, cliProtocol: null, adminState: null,
})
const session = (id: string, name: string, host: string) => ({ id, name, host } as Session)
const SESSIONS = [session('s1', 'pe1', '192.0.2.1'), session('s2', 'lab-box', '192.0.2.99')]

beforeEach(() => {
  enabled.on = true
  listNsoSources.mockReset().mockResolvedValue([
    { id: 'nso-a', name: 'Lab NSO', api_resource_id: 'r1' },
    { id: 'nso-b', name: 'Prod NSO', api_resource_id: 'r2' },
  ])
  listNsoDevices.mockReset().mockResolvedValue([dev('pe1', '192.0.2.1'), dev('pe2', '192.0.2.2')])
})

function setup(props: Partial<Parameters<typeof MopNsoTarget>[0]> = {}) {
  const onSourceChange = vi.fn()
  const onDeviceMapChange = vi.fn()
  const r = render(
    <MopNsoTarget
      sourceId={null}
      sessions={SESSIONS}
      selectedSessionIds={['s1', 's2']}
      deviceMap={{}}
      onSourceChange={onSourceChange}
      onDeviceMapChange={onDeviceMapChange}
      {...props}
    />,
  )
  return { ...r, onSourceChange, onDeviceMapChange }
}

describe('MopNsoTarget', () => {
  it('renders nothing when NSO is disabled', () => {
    enabled.on = false
    const { container } = setup()
    expect(container).toBeEmptyDOMElement()
    expect(listNsoSources).not.toHaveBeenCalled()
  })

  it('lists NSO servers', async () => {
    const { onSourceChange } = setup()
    const select = await screen.findByRole('combobox', { name: 'NSO server' })
    await waitFor(() => expect(screen.getByRole('option', { name: 'Prod NSO' })).toBeInTheDocument())
    fireEvent.change(select, { target: { value: 'nso-a' } })
    expect(onSourceChange).toHaveBeenCalledWith('nso-a')
  })

  it('auto-maps sessions by name/host and reports the map', async () => {
    const { onDeviceMapChange } = setup({ sourceId: 'nso-a' })
    await waitFor(() => expect(onDeviceMapChange).toHaveBeenCalledWith({ s1: 'pe1' }))
    expect(listNsoDevices).toHaveBeenCalledWith('nso-a')
  })

  it('warns about a session that is not in NSO and lets you pick a device', async () => {
    const { onDeviceMapChange } = setup({ sourceId: 'nso-a', deviceMap: { s1: 'pe1' } })
    expect(await screen.findByText('not in NSO')).toBeInTheDocument()
    const pick = screen.getByRole('combobox', { name: 'NSO device for lab-box' })
    fireEvent.change(pick, { target: { value: 'pe2' } })
    expect(onDeviceMapChange).toHaveBeenLastCalledWith({ s1: 'pe1', s2: 'pe2' })
  })

  it('switching server clears the map', async () => {
    const { onSourceChange, onDeviceMapChange } = setup({ sourceId: 'nso-a', deviceMap: { s1: 'pe1' } })
    const select = await screen.findByRole('combobox', { name: 'NSO server' })
    await waitFor(() => expect(screen.getByRole('option', { name: 'Prod NSO' })).toBeInTheDocument())
    fireEvent.change(select, { target: { value: 'nso-b' } })
    expect(onSourceChange).toHaveBeenCalledWith('nso-b')
    expect(onDeviceMapChange).toHaveBeenCalledWith({})
  })

  it('auto-match maps unmapped sessions by case-insensitive name or by host, keeping existing choices', async () => {
    listNsoDevices.mockResolvedValue([dev('PE1', '10.0.0.1'), dev('pe2', '192.0.2.2'), dev('lab-box.example', '192.0.2.99')])
    const sessions = [session('s1', 'pe1', '1.1.1.1'), session('s2', 'x', 'lab-box.example'), session('s3', 'pe2', '1.1.1.3'), session('s4', 'zzz', '9.9.9.9')]
    const { onDeviceMapChange } = setup({ sourceId: 'nso-a', sessions, selectedSessionIds: ['s1', 's2', 's3', 's4'], deviceMap: { s3: 'custom' } })
    await screen.findByRole('combobox', { name: 'NSO device for pe1' })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Auto-match' })).toBeEnabled())
    onDeviceMapChange.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Auto-match' }))
    expect(onDeviceMapChange).toHaveBeenLastCalledWith({ s1: 'PE1', s2: 'lab-box.example', s3: 'custom' })
  })

  it('the device field is a searchable input over the NSO devices', async () => {
    const { onDeviceMapChange } = setup({ sourceId: 'nso-a', deviceMap: { s1: 'pe1' } })
    const input = await screen.findByRole('combobox', { name: 'NSO device for lab-box' })
    expect(input.tagName).toBe('INPUT')
    await waitFor(() => expect(document.querySelectorAll('datalist option').length).toBeGreaterThan(0))
    fireEvent.change(input, { target: { value: 'pe' } })
    expect(onDeviceMapChange).not.toHaveBeenCalledWith(expect.objectContaining({ s2: 'pe' }))
    fireEvent.change(input, { target: { value: 'pe2' } })
    expect(onDeviceMapChange).toHaveBeenLastCalledWith({ s1: 'pe1', s2: 'pe2' })
  })

  it('is a titled card', () => {
    setup()
    expect(screen.getByRole('heading', { name: 'NSO' })).toBeInTheDocument()
  })
})
