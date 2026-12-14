import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { GuardHoldDialog } from './GuardHoldDialog'
import { CommandWarningDialog } from './CommandWarningDialog'
import { __resetPlatformForTests } from '../utils/platform'
import type { SafetyAnalysis } from '../types/commandSafety'

const hold = { id: '1', command: 'shutdown', verdict: 'hold', reason: 'severs session', objects: [], block_lines: 1 }
const analysis = { command: 'erase startup-config', level: 'dangerous', warnings: [{ severity: 'high', message: 'wipes config' }] } as unknown as SafetyAnalysis

function setPlatform(p: 'macos' | 'windows') {
  vi.stubGlobal('location', { ...window.location, search: `?platform=${p}` })
  __resetPlatformForTests()
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  __resetPlatformForTests()
})

describe.each(['macos', 'windows'] as const)('destructive dialogs on %s', (platform) => {
  it('GuardHoldDialog focuses Cancel and Enter does not send', () => {
    setPlatform(platform)
    const onProceed = vi.fn()
    render(<GuardHoldDialog hold={hold} onProceed={onProceed} onCancel={vi.fn()} />)
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    expect(document.activeElement).toBe(cancel)
    fireEvent.keyDown(cancel, { key: 'Enter' })
    fireEvent.keyDown(document.body, { key: 'Enter' })
    expect(onProceed).not.toHaveBeenCalled()
  })

  it('CommandWarningDialog focuses Cancel and Enter does not proceed', () => {
    setPlatform(platform)
    const onProceed = vi.fn()
    render(<CommandWarningDialog analysis={analysis} onProceed={onProceed} onCancel={vi.fn()} />)
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    expect(document.activeElement).toBe(cancel)
    fireEvent.keyDown(cancel, { key: 'Enter' })
    expect(onProceed).not.toHaveBeenCalled()
  })
})
