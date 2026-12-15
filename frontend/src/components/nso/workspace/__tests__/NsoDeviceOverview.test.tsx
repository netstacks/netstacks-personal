import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({ runNsoAction: vi.fn() }))
vi.mock('../../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...api }))
const confirm = vi.hoisted(() => ({ confirmDialog: vi.fn() }))
vi.mock('../../../ConfirmDialog', () => confirm)
vi.mock('@monaco-editor/react', () => ({
  default: ({ value, language }: { value: string; language: string }) => (
    <textarea data-testid="code" data-language={language} readOnly value={value} onChange={() => {}} />
  ),
}))

import NsoDeviceOverview from '../NsoDeviceOverview'
import type { NsoDevice } from '../../../../api/nso'

const device = (adminState: string | null = 'unlocked'): NsoDevice => ({
  name: 'pe01.example.net', address: '192.0.2.10', port: 22, authgroup: 'default', description: null, nedType: 'cli',
  nedId: 'cisco-iosxr-cli-7.76', nedKey: 'cisco-iosxr-cli-7.76:cisco-iosxr-cli-7.76', cliProtocol: 'ssh', adminState,
})
const ok = (data: unknown) => ({ ok: true, status: 200, data, text: null, error: null, dry_run: false, dry_run_confirmed: false })

const renderOverview = (d = device()) => render(
  <NsoDeviceOverview sourceId="src1" device={d} link={null} session={null} matchCount={0} caps={null} capsLoading={false} onLink={() => {}} onCreateSession={() => {}} />,
)

beforeEach(() => {
  api.runNsoAction.mockReset()
  confirm.confirmDialog.mockReset()
})
afterEach(() => cleanup())

describe('NsoDeviceOverview', () => {
  it('shows the admin state as a badge in the header', () => {
    renderOverview(device('southbound-locked'))
    const badge = screen.getByLabelText('Admin state: southbound-locked')
    expect(badge).toHaveTextContent('southbound-locked')
    expect(badge.className).toContain('nso-badge')
  })

  it('runs check-sync without asking and shows the result', async () => {
    api.runNsoAction.mockResolvedValue(ok({ 'tailf-ncs:output': { result: 'in-sync' } }))
    renderOverview()
    fireEvent.click(screen.getByRole('button', { name: 'Check sync' }))
    expect(await screen.findByText('in-sync')).toBeInTheDocument()
    expect(api.runNsoAction.mock.calls[0][1]).toBe('/ncs:devices/device{pe01.example.net}/check-sync')
    expect(confirm.confirmDialog).not.toHaveBeenCalled()
  })

  it('shows compare-config output with XML formatted', async () => {
    api.runNsoAction.mockResolvedValue(ok({ 'tailf-ncs:output': { diff: '<config><x>1</x></config>' } }))
    renderOverview()
    fireEvent.click(screen.getByRole('button', { name: 'Compare config' }))
    const code = await screen.findByTestId('code') as HTMLTextAreaElement
    expect(code.dataset.language).toBe('xml')
    expect(api.runNsoAction.mock.calls[0][1]).toMatch(/\/compare-config$/)
  })

  it('asks before sync-from, naming the device, and does nothing when declined', async () => {
    confirm.confirmDialog.mockResolvedValue(false)
    renderOverview()
    fireEvent.click(screen.getByRole('button', { name: 'Sync from' }))
    await waitFor(() => expect(confirm.confirmDialog).toHaveBeenCalled())
    expect(JSON.stringify(confirm.confirmDialog.mock.calls[0][0].body)).toContain('pe01.example.net')
    expect(api.runNsoAction).not.toHaveBeenCalled()
  })

  it('runs sync-from once confirmed', async () => {
    confirm.confirmDialog.mockResolvedValue(true)
    api.runNsoAction.mockResolvedValue(ok({ 'tailf-ncs:output': { result: true } }))
    renderOverview()
    fireEvent.click(screen.getByRole('button', { name: 'Sync from' }))
    await waitFor(() => expect(api.runNsoAction).toHaveBeenCalled())
    expect(api.runNsoAction.mock.calls[0][1]).toBe('/ncs:devices/device{pe01.example.net}/sync-from')
  })

  it('shows an error from NSO', async () => {
    api.runNsoAction.mockResolvedValue({ ok: false, status: 403, data: null, text: null, error: 'access denied', dry_run: false, dry_run_confirmed: false })
    renderOverview()
    fireEvent.click(screen.getByRole('button', { name: 'Check sync' }))
    expect(await screen.findByText('access denied')).toBeInTheDocument()
  })
})
