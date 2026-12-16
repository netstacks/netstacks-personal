import { describe, it, expect, vi, beforeEach } from 'vitest'

const net = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('../client', () => ({
  getClient: () => ({ mode: 'standalone', http: { post: net.post, get: vi.fn(), put: vi.fn(), delete: vi.fn() } }),
  getCurrentMode: () => 'standalone',
}))

import { generateScript, GENERATE_SCRIPT_TIMEOUT_MS } from '../scripts'

beforeEach(() => { net.post.mockReset() })

describe('generateScript', () => {
  it('allows a slow model more than the default 30 seconds', async () => {
    net.post.mockResolvedValue({ data: { script: 'print(1)', explanation: '' } })
    await generateScript('uptime')
    expect(GENERATE_SCRIPT_TIMEOUT_MS).toBeGreaterThanOrEqual(180000)
    expect(net.post.mock.calls[0][2]).toMatchObject({ timeout: GENERATE_SCRIPT_TIMEOUT_MS })
  })

  it('says the model took too long when the request times out', async () => {
    net.post.mockImplementation(() => Promise.reject(Object.assign(new Error('timeout of 180000ms exceeded'), { code: 'ECONNABORTED' })))
    await expect(generateScript('uptime')).rejects.toThrow(/took longer than 3 minutes/)
  })

  it('reports a stop as an AbortError, so the dialog can say it was stopped', async () => {
    net.post.mockImplementation(() => Promise.reject(Object.assign(new Error('canceled'), { code: 'ERR_CANCELED', name: 'CanceledError' })))
    await expect(generateScript('uptime')).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('says the agent could not be reached when there is no response', async () => {
    net.post.mockImplementation(() => Promise.reject(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })))
    await expect(generateScript('uptime')).rejects.toThrow(/Could not reach the NetStacks agent/)
  })

  it('passes on the reason the agent gives, with the status when it gives none', async () => {
    net.post.mockImplementation(() => Promise.reject({ response: { status: 502, data: { error: 'Anthropic: overloaded', code: 'PROVIDER_ERROR' } } }))
    await expect(generateScript('uptime')).rejects.toThrow('Anthropic: overloaded')
    net.post.mockImplementation(() => Promise.reject({ response: { status: 500, data: {} } }))
    await expect(generateScript('uptime')).rejects.toThrow('Failed to generate script (HTTP 500)')
  })
})
