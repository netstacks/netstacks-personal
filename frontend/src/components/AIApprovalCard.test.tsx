import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'
import AIApprovalCard from './AIApprovalCard'
import { __resetPlatformForTests } from '../utils/platform'
import type { PendingCommand } from '../api/agent'

const pending = [{ id: 't1', command: 'show version', sessionId: 's1', sessionName: 'core-rtr-01', toolName: 'run_command', reason: 'Device command' }] as unknown as PendingCommand[]

function renderOn(platform: 'macos' | 'windows' | 'linux') {
  vi.stubGlobal('location', { ...window.location, search: `?platform=${platform}` })
  __resetPlatformForTests()
  render(<AIApprovalCard pending={pending} onApprove={() => {}} onReject={() => {}} />)
  return screen.getAllByRole('button').map(b => b.textContent?.trim())
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  __resetPlatformForTests()
})

describe('AIApprovalCard', () => {
  it.each(['macos', 'linux'] as const)('puts Approve rightmost on %s', (platform) => {
    expect(renderOn(platform)).toEqual(['Reject', 'Approve'])
  })

  it('puts Approve first on Windows', () => {
    expect(renderOn('windows')).toEqual(['Approve', 'Reject'])
  })

  describe('per-call decisions', () => {
    const batch = [
      { id: 'a', command: 'show version', sessionId: 's1', sessionName: 'r1', toolName: 'run_command', reason: 'x' },
      { id: 'b', command: 'conf t', sessionId: 's1', sessionName: 'r1', toolName: 'run_command', reason: 'y' },
    ] as unknown as PendingCommand[]

    it('submits only the approved ids once every row has a decision', () => {
      const onDecide = vi.fn()
      render(<AIApprovalCard pending={batch} onApprove={() => {}} onReject={() => {}} onDecide={onDecide} />)
      const submit = screen.getByRole('button', { name: 'Submit' }) as HTMLButtonElement
      expect(submit.disabled).toBe(true)
      fireEvent.click(within(screen.getByRole('group', { name: 'Decision for show version' })).getByText('Approve'))
      expect(submit.disabled).toBe(true)
      fireEvent.click(within(screen.getByRole('group', { name: 'Decision for conf t' })).getByText('Reject'))
      expect(submit.disabled).toBe(false)
      fireEvent.click(submit)
      expect(onDecide).toHaveBeenCalledWith(['a'])
    })

    it('keeps Approve All / Reject All', () => {
      const onApprove = vi.fn(), onReject = vi.fn()
      render(<AIApprovalCard pending={batch} onApprove={onApprove} onReject={onReject} onDecide={() => {}} />)
      fireEvent.click(screen.getByRole('button', { name: /Approve All/ }))
      fireEvent.click(screen.getByRole('button', { name: /Reject All/ }))
      expect(onApprove).toHaveBeenCalledOnce()
      expect(onReject).toHaveBeenCalledOnce()
    })
  })
})
