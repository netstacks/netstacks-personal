import { describe, it, expect, vi, beforeEach } from 'vitest'

const net = vi.hoisted(() => ({ post: vi.fn(), mode: 'standalone' as 'standalone' | 'enterprise' }))
vi.mock('../client', () => ({
  getClient: () => ({ mode: net.mode, http: { post: net.post, get: vi.fn(), put: vi.fn(), delete: vi.fn() } }),
  getCurrentMode: () => net.mode,
}))

import { AI_OFF_MESSAGE, aiOffError, analyzeHighlights, sendChatMessage } from '../ai'
import { setFeaturesForTests } from '../../features/store'

beforeEach(() => {
  net.post.mockReset()
  net.post.mockResolvedValue({ data: { response: 'hello', highlights: [] } })
  net.mode = 'standalone'
})

describe('AI calls follow the AI switch', () => {
  it('sendChatMessage makes no request when AI is off', async () => {
    setFeaturesForTests('none')
    await expect(sendChatMessage([{ role: 'user', content: 'hi' }])).rejects.toThrow('AI is turned off in Settings → Features')
    expect(net.post).not.toHaveBeenCalled()
    expect(AI_OFF_MESSAGE).toBe('AI is turned off in Settings → Features')
  })

  it('sendChatMessage goes through when AI is on', async () => {
    setFeaturesForTests({ ai: true })
    await expect(sendChatMessage([{ role: 'user', content: 'hi' }])).resolves.toBe('hello')
    expect(net.post).toHaveBeenCalledTimes(1)
  })

  it('terminal output is not sent for AI highlighting when AI is off', async () => {
    setFeaturesForTests('none')
    await analyzeHighlights('show version output').catch(() => undefined)
    expect(net.post).not.toHaveBeenCalled()
  })

  it('aiOffError is null while AI is on, and in enterprise mode (the Controller decides)', () => {
    setFeaturesForTests({ ai: true })
    expect(aiOffError()).toBeNull()
    setFeaturesForTests('none')
    expect(aiOffError()?.message).toBe('AI is turned off in Settings → Features')
    net.mode = 'enterprise'
    expect(aiOffError()).toBeNull()
  })
})
