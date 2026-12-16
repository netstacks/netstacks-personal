import { describe, it, expect, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'

vi.mock('../../api/ai', () => ({ sendChatMessage: vi.fn() }))

import { sendChatMessage } from '../../api/ai'
import { useAiPilot } from '../useAiPilot'
import type { UseMopExecutionReturn, PhaseRunSummary } from '../useMopExecution'

describe('useAiPilot — NSO approval gate', () => {
  it('stops the autonomous run when an NSO dry-run waits for approval (never commits it)', async () => {
    const summary: PhaseRunSummary = {
      stepType: 'change', deviceIds: ['lane'], results: [], failedDeviceIds: [], errors: {},
      aborted: false, paused: false, awaitingApproval: true,
    }
    const runPhase = vi.fn().mockResolvedValue(summary)
    const commitNsoStep = vi.fn()
    const hook = {
      state: { execution: { status: 'running' }, devices: [], stepsByDevice: {} },
      runPhase, commitNsoStep, loadSteps: vi.fn().mockResolvedValue([]), resumeExecution: vi.fn(),
    } as unknown as UseMopExecutionReturn
    const { result } = renderHook(() => useAiPilot(hook))
    act(() => { result.current.activate(3) })
    await act(async () => { await result.current.runPhaseWithGate('change') })
    expect(runPhase).toHaveBeenCalledTimes(1)
    expect(sendChatMessage).not.toHaveBeenCalled()
    expect(commitNsoStep).not.toHaveBeenCalled()
    expect(result.current.state.commentary.some(c => /NSO.*approv/i.test(c.message))).toBe(true)
  })
})
