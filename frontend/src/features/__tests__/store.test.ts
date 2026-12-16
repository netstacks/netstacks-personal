import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ getFeatures: vi.fn(), setFeature: vi.fn() }))
const env = vi.hoisted(() => ({ mode: 'standalone' as 'standalone' | 'enterprise', hasFeature: vi.fn((_n: string) => false) }))
vi.mock('../../api/features', () => api)
vi.mock('../../api/client', () => ({ getCurrentMode: () => env.mode }))
vi.mock('../../stores/capabilitiesStore', () => ({
  useCapabilitiesStore: Object.assign((sel: (s: unknown) => unknown) => sel({ capabilities: null, hasFeature: env.hasFeature }), {
    getState: () => ({ hasFeature: env.hasFeature }),
  }),
}))

import { FEATURES, type FeatureId } from '../registry'
import { featureOn, localFeatureOn, setFeaturesForTests, useFeatureStore } from '../store'
import { notifyFeatureDisabled } from '../disabledSignal'

const allOff = Object.fromEntries(FEATURES.map(f => [f.id, false])) as Record<FeatureId, boolean>

beforeEach(() => {
  env.mode = 'standalone'
  env.hasFeature.mockReset().mockReturnValue(false)
  api.getFeatures.mockReset()
  useFeatureStore.setState({ values: null })
})
afterEach(() => { vi.useRealTimers() })

describe('feature switches', () => {
  it('lists the twenty ids in order, each with a name and description', () => {
    expect(FEATURES.map(f => f.id)).toEqual(['ai', 'enrichment', 'integrations', 'nso', 'custom_actions', 'apis', 'workspaces', 'scripts', 'topology', 'mops', 'docs', 'recording', 'sftp', 'tunnels', 'snippets', 'scratchpad', 'highlighting', 'clipboard_history', 'layouts', 'remote_agents'])
    for (const f of FEATURES) {
      expect(f.name.length).toBeGreaterThan(1)
      expect(f.description.length).toBeGreaterThan(10)
    }
  })

  it('treats everything as off until values have loaded', () => {
    expect(featureOn('ai')).toBe(false)
    expect(localFeatureOn('ai')).toBe(false)
  })

  it('answers from the switches in local mode', async () => {
    api.getFeatures.mockResolvedValue({ ...allOff, mops: true })
    await useFeatureStore.getState().load()
    expect(featureOn('mops')).toBe(true)
    expect(featureOn('docs')).toBe(false)
    expect(localFeatureOn('mops')).toBe(true)
    // A Controller capability name makes no difference locally.
    expect(featureOn('docs', 'mops')).toBe(false)
  })

  it('never restricts in enterprise mode, and defers to a named capability', () => {
    env.mode = 'enterprise'
    expect(featureOn('topology')).toBe(true)
    env.hasFeature.mockImplementation((n: string) => n === 'mops')
    expect(featureOn('mops', 'mops')).toBe(true)
    expect(featureOn('sftp', 'central_sftp')).toBe(false)
    expect(localFeatureOn('snippets')).toBe(false)
  })

  it('retries the load until the agent answers', async () => {
    vi.useFakeTimers()
    api.getFeatures.mockRejectedValueOnce(new Error('down')).mockRejectedValueOnce(new Error('down')).mockResolvedValue({ ...allOff, ai: true })
    const loading = useFeatureStore.getState().load()
    await vi.advanceTimersByTimeAsync(4000)
    await loading
    expect(api.getFeatures).toHaveBeenCalledTimes(3)
    expect(featureOn('ai')).toBe(true)
  })

  it('shares one load between callers that ask at the same time', async () => {
    api.getFeatures.mockResolvedValue(allOff)
    await Promise.all([useFeatureStore.getState().load(), useFeatureStore.getState().load()])
    expect(api.getFeatures).toHaveBeenCalledTimes(1)
  })

  it('reloads when the agent refuses a request for a disabled feature', async () => {
    api.getFeatures.mockResolvedValue({ ...allOff, docs: true })
    await useFeatureStore.getState().load()
    api.getFeatures.mockResolvedValue(allOff)
    notifyFeatureDisabled()
    await vi.waitFor(() => expect(featureOn('docs')).toBe(false))
  })

  it('does not load in enterprise mode', async () => {
    env.mode = 'enterprise'
    await useFeatureStore.getState().load()
    expect(api.getFeatures).not.toHaveBeenCalled()
  })

  it('test helper sets all, none or a few', () => {
    setFeaturesForTests('all'); expect(FEATURES.every(f => featureOn(f.id))).toBe(true)
    setFeaturesForTests('none'); expect(FEATURES.some(f => featureOn(f.id))).toBe(false)
    setFeaturesForTests({ nso: true }); expect(FEATURES.filter(f => featureOn(f.id)).map(f => f.id)).toEqual(['nso'])
  })
})
