import { describe, expect, it, vi, beforeEach } from 'vitest'

const net = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn(), mode: 'standalone' as 'standalone' | 'enterprise' }))
vi.mock('../../api/client', () => ({
  getClient: () => ({ mode: net.mode, http: { post: net.post, get: net.get, put: vi.fn(), delete: vi.fn() } }),
  getCurrentMode: () => net.mode,
}))

import { planStepSources, stepSourceIssues, unavailableStepNote } from '../../components/mop/mopHelpers'
import { execMopCommand } from '../../api/mopTestTerminal'
import { searchEntities } from '../../api/search'
import { toolFeature, toolsForFeatures } from '../../lib/agentToolFeatures'
import { setFeaturesForTests } from '../store'
import type { FeatureId } from '../registry'
import type { MopStep } from '../../types/change'

const on = (...ids: FeatureId[]) => (id: FeatureId) => ids.includes(id)
const step = (over: Partial<MopStep>) => ({ id: 's', order: 1, step_type: 'change', command: 'show version', execution_source: 'cli', ...over }) as MopStep

beforeEach(() => { net.post.mockReset(); net.get.mockReset(); net.mode = 'standalone' })

describe('MOP step sources need their feature', () => {
  it('step sources follow apis, scripts and nso', () => {
    expect(planStepSources(false, on())).toEqual(['cli'])
    expect(planStepSources(false, on('apis'))).toEqual(['cli', 'quick_action'])
    expect(planStepSources(false, on('scripts'))).toEqual(['cli', 'script'])
    expect(planStepSources(true, on())).toEqual(['cli', 'nso'])
    expect(planStepSources(true, on('apis', 'scripts'))).toEqual(['cli', 'quick_action', 'script', 'nso'])
  })

  it('a saved script step is read-only with a note while scripts is off', () => {
    const script = step({ execution_source: 'script', script_id: 'sc1' })
    expect(unavailableStepNote(script, on())).toBe('Turn on Python scripts in Settings → Features to edit or run this step')
    expect(unavailableStepNote(script, on('scripts'))).toBeNull()
    expect(unavailableStepNote(step({ execution_source: 'quick_action' }), on())).toBe('Turn on API client in Settings → Features to edit or run this step')
    expect(unavailableStepNote(step({}), on())).toBeNull()
  })

  it('a plan with a step of an off feature cannot start, and says why', () => {
    const steps = [step({}), step({ id: 'b', execution_source: 'script', description: 'Audit' }), step({ id: 'c', execution_source: 'script' })]
    expect(stepSourceIssues(steps, on())).toEqual(['Turn on Python scripts in Settings → Features to run this plan (it has script steps)'])
    expect(stepSourceIssues(steps, on('scripts'))).toEqual([])
  })
})

describe('MOP Test Terminal', () => {
  it('the local test terminal posts to /mop/test-command', async () => {
    net.post.mockResolvedValue({ data: { success: true, output: 'ok', execution_time_ms: 1 } })
    await execMopCommand('s1', 'show version')
    expect(net.post).toHaveBeenCalledWith('/mop/test-command', { session_id: 's1', command: 'show version', timeout_secs: 30 })
  })

  it('the enterprise test terminal still posts to the device exec-command route', async () => {
    net.mode = 'enterprise'
    net.post.mockResolvedValue({ data: { success: true, output: 'ok', execution_time_ms: 1 } })
    await execMopCommand('d1', 'show version')
    expect(net.post).toHaveBeenCalledWith('/devices/d1/exec-command', { command: 'show version', timeout_secs: 30 })
  })
})

describe('global search', () => {
  const hits = ['session', 'topology', 'device', 'mop', 'quick-action', 'snippet', 'doc', 'script', 'workspace']
    .map((type, i) => ({ type, id: String(i), title: type, score: 1 }))

  it('omits result types of features that are off', async () => {
    net.get.mockResolvedValue({ data: { results: hits } })
    setFeaturesForTests('none')
    expect((await searchEntities('x')).map(h => h.type)).toEqual(['session'])
    setFeaturesForTests({ topology: true, snippets: true })
    expect((await searchEntities('x')).map(h => h.type)).toEqual(['session', 'topology', 'device', 'snippet'])
    setFeaturesForTests('all')
    expect(await searchEntities('x')).toHaveLength(hits.length)
  })
})

describe('agent tool families', () => {
  const names = ['run_command', 'netbox_get_neighbors', 'librenms_list_devices', 'netstacks_crawler_search', 'send_email',
    'nso_restconf', 'create_mop', 'analyze_change_diff', 'discover_neighbors', 'update_topology_device',
    'call_api_resource', 'navigate_to_mop', 'navigate_to_topology', 'list_integration_sources', 'save_memory']
  const tools = names.map(name => ({ name }))

  it('names the feature of each family', () => {
    expect(Object.fromEntries(names.map(n => [n, toolFeature(n)]))).toEqual({
      run_command: null, save_memory: null, list_integration_sources: null,
      netbox_get_neighbors: 'integrations', librenms_list_devices: 'integrations', netstacks_crawler_search: 'integrations', send_email: 'integrations',
      nso_restconf: 'nso',
      create_mop: 'mops', analyze_change_diff: 'mops', navigate_to_mop: 'mops',
      discover_neighbors: 'topology', update_topology_device: 'topology', navigate_to_topology: 'topology',
      call_api_resource: 'apis',
    })
  })

  it('the agent tool list has no NetBox tools without integrations and no NSO tools without nso', () => {
    expect(toolsForFeatures(tools, on()).map(t => t.name)).toEqual(['run_command', 'list_integration_sources', 'save_memory'])
    const withNso = toolsForFeatures(tools, on('nso')).map(t => t.name)
    expect(withNso).toContain('nso_restconf')
    expect(withNso).not.toContain('netbox_get_neighbors')
    expect(toolsForFeatures(tools, () => true)).toHaveLength(tools.length)
  })

  it('document tools need docs', async () => {
    const { AGENT_TOOL_CATALOG_DOCUMENT_NAMES } = await import('../../lib/agentToolFeatures')
    expect(AGENT_TOOL_CATALOG_DOCUMENT_NAMES.length).toBeGreaterThan(0)
    for (const name of AGENT_TOOL_CATALOG_DOCUMENT_NAMES) expect(toolFeature(name), name).toBe('docs')
  })
})
