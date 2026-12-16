import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const mode = vi.hoisted(() => ({ value: 'professional' as string | null }))
vi.mock('../../api/client', async (orig) => ({ ...(await orig<object>()), getCurrentMode: () => mode.value }))

import { useNsoEnabled } from '../useNsoEnabled'
import { setFeaturesForTests } from '../../features/store'

afterEach(() => { mode.value = 'professional' })

describe('useNsoEnabled', () => {
  it('is off until the Cisco NSO feature is turned on, and follows it live', () => {
    setFeaturesForTests('none')
    const { result } = renderHook(() => useNsoEnabled())
    expect(result.current).toBe(false)
    act(() => setFeaturesForTests({ nso: true }))
    expect(result.current).toBe(true)
  })

  it('stays off in enterprise mode', () => {
    mode.value = 'enterprise'
    setFeaturesForTests('all')
    expect(renderHook(() => useNsoEnabled()).result.current).toBe(false)
  })
})
