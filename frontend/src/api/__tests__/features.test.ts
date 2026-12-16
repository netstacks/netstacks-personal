import { beforeEach, describe, expect, it, vi } from 'vitest'
import axios from 'axios'

const http = { get: vi.fn(), put: vi.fn() }
vi.mock('../client', () => ({ getClient: () => ({ http }), getCurrentMode: () => 'standalone' }))

import { getFeatures, setFeature } from '../features'
import { createAgentHttpClient } from '../localClient'
import { onFeatureDisabled } from '../../features/disabledSignal'

const list = (on: string[]) => ({ data: { features: ['ai', 'docs', 'tunnels', 'mops'].map(id => ({ id, name: id, enabled: on.includes(id) })) } })

beforeEach(() => { http.get.mockReset(); http.put.mockReset() })

describe('features API', () => {
  it('reads the switches as a record; anything the agent does not list is off', async () => {
    http.get.mockResolvedValue(list(['docs']))
    const values = await getFeatures()
    expect(http.get).toHaveBeenCalledWith('/features')
    expect(values.docs).toBe(true)
    expect(values.ai).toBe(false)
    expect(values.remote_agents).toBe(false)
    expect(Object.keys(values)).toHaveLength(20)
  })

  it('sets one switch and returns the new values', async () => {
    http.put.mockResolvedValue(list(['docs', 'tunnels']))
    const result = await setFeature('tunnels', true)
    expect(http.put).toHaveBeenCalledWith('/features/tunnels', { enabled: true, force: false })
    expect(result.ok && result.values.tunnels).toBe(true)
  })

  it('maps a 409 FEATURE_BUSY to a result, not a throw', async () => {
    http.put.mockRejectedValue({ response: { status: 409, data: { code: 'FEATURE_BUSY', running: ['1 open tunnel'] } } })
    expect(await setFeature('tunnels', false)).toEqual({ ok: false, code: 'FEATURE_BUSY', running: ['1 open tunnel'] })
    expect(http.put).toHaveBeenCalledWith('/features/tunnels', { enabled: false, force: false })
  })

  it('maps a 409 FEATURE_IN_USE to a result carrying the message', async () => {
    http.put.mockRejectedValue({ response: { status: 409, data: { code: 'FEATURE_IN_USE', error: 'A MOP execution is running. Finish or abort it first.' } } })
    expect(await setFeature('mops', false, true)).toEqual({ ok: false, code: 'FEATURE_IN_USE', message: 'A MOP execution is running. Finish or abort it first.' })
    expect(http.put).toHaveBeenCalledWith('/features/mops', { enabled: false, force: true })
  })

  it('still throws for any other failure', async () => {
    http.put.mockRejectedValue(new Error('network down'))
    await expect(setFeature('ai', true)).rejects.toThrow('network down')
  })
})

describe('agent client', () => {
  const failingWith = (status: number, data: unknown) => {
    const client = createAgentHttpClient('https://127.0.0.1:1', 'token')
    client.defaults.adapter = async config => { throw new axios.AxiosError('refused', 'ERR', config, null, { status, data, statusText: '', headers: {}, config }) }
    return client
  }

  it('signals a refused request for a disabled feature, and still rejects', async () => {
    const heard = vi.fn()
    const off = onFeatureDisabled(heard)
    await expect(failingWith(403, { code: 'FEATURE_DISABLED', feature: 'docs' }).get('/docs')).rejects.toBeTruthy()
    expect(heard).toHaveBeenCalledTimes(1)
    await expect(failingWith(403, { code: 'VAULT_LOCKED' }).get('/vault')).rejects.toBeTruthy()
    await expect(failingWith(500, { code: 'FEATURE_DISABLED' }).get('/x')).rejects.toBeTruthy()
    expect(heard).toHaveBeenCalledTimes(1)
    off()
  })
})
