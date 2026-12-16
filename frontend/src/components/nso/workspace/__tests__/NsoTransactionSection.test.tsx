import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({ nsoRestconf: vi.fn() }))
vi.mock('../../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...api }))
const confirm = vi.hoisted(() => ({ confirmDialog: vi.fn() }))
vi.mock('../../../ConfirmDialog', () => confirm)
vi.mock('@monaco-editor/react', () => ({
  default: ({ value }: { value: string }) => <textarea data-testid="code" readOnly value={value} onChange={() => {}} />,
}))

import NsoTransactionSection from '../NsoTransactionSection'

const JSON_PAYLOAD = '{"tailf-ncs:devices": {"device": [{"name": "r1", "description": "edge"}]}}'
const XML_PAYLOAD = '<config xmlns="http://tail-f.com/ns/config/1.0"><devices xmlns="http://tail-f.com/ns/ncs"/></config>'
const dryRunOk = { ok: true, status: 200, text: null, error: null, dry_run: true, dry_run_confirmed: true,
  data: { 'dry-run-result': { native: { device: [{ name: 'r1', data: 'description edge' }] } } } }
const payload = () => screen.getByRole('textbox', { name: 'Transaction payload' })
const paste = (text: string) => fireEvent.change(payload(), { target: { value: text } })

beforeEach(() => {
  localStorage.clear()
  api.nsoRestconf.mockResolvedValue(dryRunOk)
  confirm.confirmDialog.mockResolvedValue(true)
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('NsoTransactionSection', () => {
  it('keeps every control above the payload', () => {
    render(<NsoTransactionSection sourceId="s1" />)
    for (const name of ['Dry-run', 'Commit']) {
      expect(screen.getByRole('button', { name }).compareDocumentPosition(payload()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('dry-runs a pasted JSON payload as a merge (PATCH /data) and shows the result per device', async () => {
    render(<NsoTransactionSection sourceId="s1" />)
    paste(JSON_PAYLOAD)
    expect(screen.getByText(/JSON/, { selector: '.nso-tx-detected' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dry-run' }))
    await waitFor(() => expect(api.nsoRestconf).toHaveBeenCalledWith('s1', {
      method: 'PATCH', path: '/data', body: JSON.parse(JSON_PAYLOAD), dry_run: 'native',
    }))
    expect(await screen.findByRole('heading', { name: 'r1' })).toBeInTheDocument()
  })

  it("sends NSO's <config> XML export as RESTCONF XML", async () => {
    render(<NsoTransactionSection sourceId="s1" />)
    paste(XML_PAYLOAD)
    fireEvent.click(screen.getByRole('button', { name: 'Dry-run' }))
    await waitFor(() => expect(api.nsoRestconf).toHaveBeenCalledWith('s1', expect.objectContaining({
      method: 'PATCH', body_xml: '<data xmlns="urn:ietf:params:xml:ns:yang:ietf-restconf"><devices xmlns="http://tail-f.com/ns/ncs"/></data>',
    })))
  })

  it('uses PUT for Replace at the given path, and blocks Replace of the whole datastore', async () => {
    render(<NsoTransactionSection sourceId="s1" />)
    paste(JSON_PAYLOAD)
    fireEvent.click(screen.getByRole('radio', { name: /Replace/ }))
    expect(screen.getByRole('alert').textContent).toMatch(/whole NSO configuration/)
    expect((screen.getByRole('button', { name: 'Dry-run' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: 'Target path' }), { target: { value: '/data/tailf-ncs:devices' } })
    fireEvent.click(screen.getByRole('button', { name: 'Dry-run' }))
    await waitFor(() => expect(api.nsoRestconf).toHaveBeenCalledWith('s1', expect.objectContaining({ method: 'PUT', path: '/data/tailf-ncs:devices' })))
  })

  it('commits after confirmation, and says whether this exact payload was dry-run', async () => {
    api.nsoRestconf.mockImplementation(async (_s: string, req: { dry_run?: string }) => (req.dry_run ? dryRunOk : { ...dryRunOk, dry_run: false, dry_run_confirmed: false, data: null }))
    render(<NsoTransactionSection sourceId="s1" sourceName="Lab" />)
    paste(JSON_PAYLOAD)
    fireEvent.click(screen.getByRole('button', { name: 'Commit' }))
    await waitFor(() => expect(confirm.confirmDialog).toHaveBeenCalled())
    const opts = confirm.confirmDialog.mock.calls[0][0] as { title: string; body: unknown }
    expect(opts.title).toBe('Commit to Lab?')
    expect(JSON.stringify(opts.body)).toMatch(/not dry-run/)
    await waitFor(() => expect(api.nsoRestconf).toHaveBeenLastCalledWith('s1', { method: 'PATCH', path: '/data', body: JSON.parse(JSON_PAYLOAD) }))
  })

  it('does not commit when the confirmation is cancelled', async () => {
    confirm.confirmDialog.mockResolvedValue(false)
    render(<NsoTransactionSection sourceId="s1" />)
    paste(JSON_PAYLOAD)
    fireEvent.click(screen.getByRole('button', { name: 'Commit' }))
    await waitFor(() => expect(confirm.confirmDialog).toHaveBeenCalled())
    expect(api.nsoRestconf).not.toHaveBeenCalled()
  })

  it('shows what NSO rejected', async () => {
    api.nsoRestconf.mockResolvedValue({ ok: false, status: 400, data: null, text: null, error: 'unknown element: foo', dry_run: true, dry_run_confirmed: false })
    render(<NsoTransactionSection sourceId="s1" />)
    paste(JSON_PAYLOAD)
    fireEvent.click(screen.getByRole('button', { name: 'Dry-run' }))
    expect(await screen.findByText(/unknown element: foo/)).toBeInTheDocument()
  })

  it('keeps the draft per NSO server', () => {
    const { unmount } = render(<NsoTransactionSection sourceId="s1" />)
    paste(JSON_PAYLOAD)
    unmount()
    render(<NsoTransactionSection sourceId="s1" />)
    expect((payload() as HTMLTextAreaElement).value).toBe(JSON_PAYLOAD)
    cleanup()
    render(<NsoTransactionSection sourceId="s2" />)
    expect((payload() as HTMLTextAreaElement).value).toBe('')
  })
})
