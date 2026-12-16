import { describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => ({ mode: 'standalone' as 'standalone' | 'enterprise' }))
vi.mock('../../api/client', () => ({ getCurrentMode: () => env.mode }))

import { TAB_TYPES, tabFeature, tabsToClose, viewAvailable, viewFeature, workspaceSections } from '../tabFeatures'
import { setFeaturesForTests } from '../store'
import type { FeatureId } from '../registry'

const on = (...ids: FeatureId[]) => (id: FeatureId) => ids.includes(id)

describe('which feature a tab or sidebar view belongs to', () => {
  it('maps every tab type', () => {
    expect(Object.fromEntries(TAB_TYPES.map(t => [t, tabFeature(t)]))).toEqual({
      terminal: null, settings: null,
      document: 'docs',
      topology: 'topology', 'device-detail': 'topology', 'link-detail': 'topology', 'backup-history': 'topology',
      mop: 'mops', nso: 'nso', 'sftp-editor': 'sftp', script: 'scripts',
      'api-request': 'apis', 'api-response': 'apis',
      workspace: 'workspaces', scratchpad: 'scratchpad',
      'agent-run': 'ai', 'ai-chat': 'ai',
      // Enterprise-only tabs: the Controller decides.
      'incident-detail': null, 'alert-detail': null,
    })
  })

  it('maps the sidebar views; the workspaces view serves three features', () => {
    expect(viewFeature('sessions')).toBeNull()
    expect(viewFeature('topology')).toBe('topology')
    expect(viewFeature('docs')).toBe('docs')
    expect(viewFeature('changes')).toBe('mops')
    expect(viewFeature('agents')).toBe('ai')
    expect(viewFeature('nso-services')).toBe('nso')
    expect(viewFeature('sftp')).toBe('sftp')
    expect(viewFeature('workspaces')).toEqual(['workspaces', 'apis', 'scripts'])
    expect(viewFeature('plugin:alerts:alert-list')).toBeNull()
  })

  it('a view is available while any of its features is on', () => {
    expect(viewAvailable('sessions', on())).toBe(true)
    expect(viewAvailable('docs', on())).toBe(false)
    expect(viewAvailable('workspaces', on())).toBe(false)
    expect(viewAvailable('workspaces', on('scripts'))).toBe(true)
    expect(viewAvailable('workspaces', on('apis'))).toBe(true)
  })

  it('the workspaces view shows only the sections that are on', () => {
    expect(workspaceSections(on('scripts'))).toEqual({ workspaces: false, scripts: true, api: false })
    expect(workspaceSections(on('apis'))).toEqual({ workspaces: false, scripts: false, api: true })
    expect(workspaceSections(on('workspaces', 'apis', 'scripts'))).toEqual({ workspaces: true, scripts: true, api: true })
  })

  it('picks the open tabs of features that are off, and leaves core tabs alone', () => {
    setFeaturesForTests({ docs: true })
    const tabs = [
      { id: 't1', type: 'terminal' as const }, { id: 'd1', type: 'document' as const }, { id: 'm1', type: 'mop' as const },
      { id: 's1', type: 'settings' as const }, { id: 'w1', type: 'workspace' as const },
    ]
    expect(tabsToClose(tabs).map(t => t.id)).toEqual(['m1', 'w1'])
  })

  it('closes nothing before the switches have loaded, and nothing in enterprise mode', async () => {
    const { useFeatureStore } = await import('../store')
    const tabs = [{ id: 'm1', type: 'mop' as const }]
    useFeatureStore.setState({ values: null })
    expect(tabsToClose(tabs)).toEqual([])
    setFeaturesForTests('none')
    env.mode = 'enterprise'
    try { expect(tabsToClose(tabs)).toEqual([]) } finally { env.mode = 'standalone' }
    expect(tabsToClose(tabs).map(t => t.id)).toEqual(['m1'])
  })
})
