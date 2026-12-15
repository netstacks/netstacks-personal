import { describe, it, expect, vi, beforeEach } from 'vitest'

const nso = vi.hoisted(() => ({ listNsoSources: vi.fn(), testNsoSource: vi.fn() }))
vi.mock('../../api/nso', async (orig) => ({ ...(await orig<object>()), ...nso }))

import { useNsoStatusStore } from '../nsoStatusStore'

beforeEach(() => {
  useNsoStatusStore.setState({ sources: [], servers: {} })
  vi.clearAllMocks()
})

describe('nsoStatusStore', () => {
  it('records a failed test as failed with its message', () => {
    useNsoStatusStore.getState().setResult('a', { success: false, message: 'NSO rejected the username or password', version: null })
    expect(useNsoStatusStore.getState().servers.a).toMatchObject({ status: 'failed', message: 'NSO rejected the username or password', version: null })
    expect(useNsoStatusStore.getState().servers.a.checkedAt).not.toBeNull()
  })

  it('records success with the version and keeps a known device count', () => {
    const s = useNsoStatusStore.getState()
    s.setDeviceCount('a', 12)
    s.setResult('a', { success: true, message: 'ok', version: '6.7.2' })
    expect(useNsoStatusStore.getState().servers.a).toMatchObject({ status: 'ok', version: '6.7.2', message: null, deviceCount: 12 })
  })

  it('checkAll loads the servers, drops removed ones and tests each', async () => {
    useNsoStatusStore.getState().setResult('gone', { success: true, message: '', version: '6.1' })
    nso.listNsoSources.mockResolvedValue([{ id: 'a', name: 'lab' }, { id: 'b', name: 'prod' }])
    nso.testNsoSource.mockImplementation(async (id: string) => ({ success: id === 'a', message: id === 'a' ? 'ok' : 'down', version: id === 'a' ? '6.7.2' : null }))
    await useNsoStatusStore.getState().checkAll()
    const { servers, sources } = useNsoStatusStore.getState()
    expect(sources.map(s => s.id)).toEqual(['a', 'b'])
    expect(Object.keys(servers).sort()).toEqual(['a', 'b'])
    expect(servers.a.status).toBe('ok')
    expect(servers.b.status).toBe('failed')
  })
})
