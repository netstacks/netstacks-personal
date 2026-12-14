import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const getVaultStatus = vi.fn()
const unlockVault = vi.fn()
vi.mock('../api/sessions', () => ({ getVaultStatus: (...a: unknown[]) => getVaultStatus(...a), unlockVault: (...a: unknown[]) => unlockVault(...a), setMasterPassword: vi.fn() }))
vi.mock('../api/vault', () => ({ getBiometricStatus: () => Promise.resolve({ supported: false, enrolled: false, enabled: false }), unlockVaultWithBiometric: vi.fn(), resetVault: vi.fn() }))
vi.mock('../hooks/useMode', () => ({ useMode: () => ({ isEnterprise: false }) }))
vi.mock('../api/client', async (orig) => ({ ...(await orig<object>()), getRemoteAgentHost: () => null }))
vi.mock('../lib/switchMode', () => ({ switchToEnterprise: vi.fn() }))

import VaultUnlockGate from './VaultUnlockGate'

const locked = { unlocked: false, has_master_password: true }

async function submit(pw: string) {
  const input = await screen.findByPlaceholderText(/enter your password/i)
  fireEvent.change(input, { target: { value: pw } })
  fireEvent.submit(input.closest('form')!)
}

beforeEach(() => { getVaultStatus.mockResolvedValue(locked) })
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('VaultUnlockGate', () => {
  it('offers Retry when the backend is unreachable', async () => {
    getVaultStatus.mockRejectedValueOnce(new Error('network'))
    render(<VaultUnlockGate><div>app</div></VaultUnlockGate>)
    const retry = await screen.findByRole('button', { name: 'Retry' })
    fireEvent.click(retry)
    await waitFor(() => expect(getVaultStatus).toHaveBeenCalledTimes(2))
  })

  it('does not call a connectivity error "Invalid password" or reveal Forgot password', async () => {
    render(<VaultUnlockGate><div>app</div></VaultUnlockGate>)
    for (let i = 0; i < 3; i++) {
      unlockVault.mockRejectedValueOnce(new Error('Network Error'))
      await submit('whatever-password')
      await waitFor(() => expect(unlockVault).toHaveBeenCalledTimes(i + 1))
    }
    expect(screen.queryByText('Invalid password')).toBeNull()
    expect(screen.queryByText('Forgot password?')).toBeNull()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  })

  it('counts only INVALID_PASSWORD toward Forgot password', async () => {
    render(<VaultUnlockGate><div>app</div></VaultUnlockGate>)
    for (let i = 0; i < 2; i++) {
      unlockVault.mockRejectedValueOnce({ response: { status: 401, data: { code: 'INVALID_PASSWORD', error: 'bad' } } })
      await submit('wrong-password-1')
      await waitFor(() => expect(unlockVault).toHaveBeenCalledTimes(i + 1))
    }
    expect(await screen.findByText('Invalid password')).toBeTruthy()
    expect(await screen.findByText('Forgot password?')).toBeTruthy()
  })
})
