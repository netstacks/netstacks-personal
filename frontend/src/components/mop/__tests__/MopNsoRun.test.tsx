import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { AxiosError, AxiosHeaders } from 'axios'
import type { MopExecutionStep } from '../../../types/mop'
vi.mock('@monaco-editor/react', () => ({
  default: ({ value, language, options }: { value: string; language: string; options?: { ariaLabel?: string } }) => (
    <textarea aria-label={options?.ariaLabel} data-language={language} readOnly value={value} onChange={() => {}} />
  ),
}))

import { MopNsoApprovalPanel, MopNsoRunOptions } from '../MopNsoRun'

const waiting = (over: Partial<MopExecutionStep> = {}): MopExecutionStep => ({
  id: 'n1', execution_device_id: 'lane', step_order: 0, step_type: 'change', command: '', mock_enabled: false,
  status: 'awaiting_approval', execution_source: 'nso', nso_kind: 'service', nso_target_label: 'l3vpn acme',
  nso_dry_run_output: '=== pe1 ===\n+ interface Gi1\n=== pe2 ===\n+ vlan 10', ...over,
})

function conflict(): AxiosError {
  const headers = new AxiosHeaders()
  return new AxiosError('409', 'ERR', undefined, undefined, {
    status: 409, statusText: 'Conflict', headers, config: { headers },
    data: { code: 'NSO_DRY_RUN_CHANGED', error: "NSO's dry-run changed" },
  })
}

describe('MopNsoApprovalPanel', () => {
  it('shows the dry-run per device', () => {
    render(<MopNsoApprovalPanel steps={[waiting()]} approver="alice" onCommit={vi.fn()} onReject={vi.fn()} onRefresh={vi.fn()} />)
    expect(screen.getByText('l3vpn acme')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'pe1' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'pe2' })).toBeInTheDocument()
    expect(screen.getByText(/\+ vlan 10/)).toBeInTheDocument()
  })

  it('Approve & commit calls onCommit for the step', async () => {
    const onCommit = vi.fn().mockResolvedValue(undefined)
    render(<MopNsoApprovalPanel steps={[waiting()]} approver="alice" onCommit={onCommit} onReject={vi.fn()} onRefresh={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /approve & commit/i }))
    await waitFor(() => expect(onCommit).toHaveBeenCalledWith('n1'))
    expect(screen.getByText(/approving as alice/i)).toBeInTheDocument()
  })

  it('a changed dry-run (409) refreshes and says to review again', async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined)
    render(<MopNsoApprovalPanel steps={[waiting()]} approver="alice" onCommit={vi.fn().mockRejectedValue(conflict())} onReject={vi.fn()} onRefresh={onRefresh} />)
    fireEvent.click(screen.getByRole('button', { name: /approve & commit/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed since you reviewed it/i)
    expect(onRefresh).toHaveBeenCalled()
  })

  it('Reject sends the reason', async () => {
    const onReject = vi.fn().mockResolvedValue(undefined)
    render(<MopNsoApprovalPanel steps={[waiting()]} approver="alice" onCommit={vi.fn()} onReject={onReject} onRefresh={vi.fn()} />)
    fireEvent.change(screen.getByRole('textbox', { name: /reason/i }), { target: { value: 'wrong vlan' } })
    fireEvent.click(screen.getByRole('button', { name: /^reject$/i }))
    await waitFor(() => expect(onReject).toHaveBeenCalledWith('n1', 'wrong vlan'))
  })

  it('a rollback step says it previews the rollback file', () => {
    render(<MopNsoApprovalPanel steps={[waiting({ nso_kind: 'rollback', step_type: 'rollback', nso_dry_run_output: 'content' })]} approver="a" onCommit={vi.fn()} onReject={vi.fn()} onRefresh={vi.fn()} />)
    expect(screen.getByText(/rollback file/i)).toBeInTheDocument()
  })
})

describe('MopNsoApprovalPanel output language', () => {
  it('shows CLI dry-runs as netcli and XML ones as xml', () => {
    const { unmount } = render(<MopNsoApprovalPanel steps={[waiting()]} approver="a" onCommit={vi.fn()} onReject={vi.fn()} onRefresh={vi.fn()} />)
    expect(screen.getByLabelText('Dry-run output: pe1')).toHaveAttribute('data-language', 'netcli')
    unmount()
    render(<MopNsoApprovalPanel steps={[waiting({ nso_dry_run_output: '<config><a/></config>' })]} approver="a" onCommit={vi.fn()} onReject={vi.fn()} onRefresh={vi.fn()} />)
    expect(screen.getByLabelText('Dry-run output')).toHaveAttribute('data-language', 'xml')
  })
})

describe('MopNsoRunOptions', () => {
  it('edits dry-run format, label, comment and commit queue', () => {
    const onChange = vi.fn()
    render(<MopNsoRunOptions options={{ nso_dry_run_format: 'cli', nso_commit_queue: 'none' }} onChange={onChange} />)
    fireEvent.click(screen.getByRole('radio', { name: 'XML' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ nso_dry_run_format: 'xml' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit label' }), { target: { value: 'CHG1' } })
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ nso_commit_label: 'CHG1' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit comment' }), { target: { value: 'hi' } })
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ nso_commit_comment: 'hi' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Commit queue' }), { target: { value: 'async' } })
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ nso_commit_queue: 'async' }))
  })
})

import { MopNsoReviewStep } from '../MopNsoRun'

describe('MopNsoReviewStep', () => {
  it('shows the reviewed dry-run, approval, rollback id and what NSO changed per device', () => {
    render(<MopNsoReviewStep step={waiting({
      status: 'passed', nso_rollback_id: 10042, approved_by: 'alice', approved_at: '2026-12-15T11:00:00Z',
      nso_modifications: 'devices device pe1\n config\n  interface Gi1\n   description acme\n  !\n !\n!',
    })} />)
    expect(screen.getByText('l3vpn acme')).toBeInTheDocument()
    expect(screen.getByText(/rollback file 10042/i)).toBeInTheDocument()
    expect(screen.getByText(/approved by alice/i)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'pe1', level: 4 })).toBeInTheDocument()
    expect(screen.getByText(/description acme/)).toBeInTheDocument()
    expect(screen.getByText(/\+ vlan 10/)).toBeInTheDocument()
  })
})
