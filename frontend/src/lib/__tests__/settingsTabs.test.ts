import { describe, it, expect } from 'vitest'
import { aiNavigableSettingsTabs, availableSettingsTabs, isSettingsTabAvailable, settingsTabsMatching, SETTINGS_TABS, whenSettingsTab } from '../settingsTabs'
import type { FeatureName } from '../../types/capabilities'
import { useCapabilitiesStore } from '../../stores/capabilitiesStore'
import type { ActiveContext } from '../../commands/types'

const standalone = { isEnterprise: false, hasFeature: () => true }
// The Controller does not emit the local-only feature flags these tabs need.
const ENTERPRISE_FEATURES = new Set<FeatureName>(['local_custom_prompts'])
const enterprise = { isEnterprise: true, hasFeature: (name: FeatureName) => ENTERPRISE_FEATURES.has(name) }

const tabs = (a: typeof standalone) => availableSettingsTabs(a).map(e => e.tab)

describe('settingsTabs', () => {
  it('standalone has every tab except Account', () => {
    expect(tabs(standalone)).toEqual(SETTINGS_TABS.map(e => e.tab).filter(t => t !== 'account'))
  })

  it('enterprise drops the tabs whose backend only the local agent has', () => {
    const available = tabs(enterprise)
    for (const tab of ['snippets', 'profiles', 'jumpHosts', 'tunnels', 'security', 'hostKeys', 'recordings', 'layouts', 'sessionLogs', 'workspaces', 'integrations', 'troubleshooting', 'customCommands'] as const) {
      expect(available).not.toContain(tab)
      expect(isSettingsTabAvailable(tab, enterprise)).toBe(false)
    }
    expect(available).toEqual(['general', 'ai', 'aiEngineer', 'prompts', 'keyboard', 'mappedKeys', 'highlighting', 'enrichment', 'documents', 'clipboard', 'enterprise', 'account'])
  })

  it('search only finds tabs the mode has', () => {
    expect(settingsTabsMatching('tunnel', standalone)).toEqual(new Set(['tunnels']))
    expect(settingsTabsMatching('tunnel', enterprise)).toEqual(new Set())
    expect(settingsTabsMatching('vault', enterprise)).toEqual(new Set())
    expect(settingsTabsMatching('clipboard', enterprise)).toEqual(new Set(['clipboard']))
    expect(settingsTabsMatching('   ', enterprise)).toBeNull()
  })

  it('the AI may open the available tabs except connection and sign-in', () => {
    expect(aiNavigableSettingsTabs(standalone)).not.toContain('enterprise')
    expect(aiNavigableSettingsTabs(standalone)).toContain('tunnels')
    expect(aiNavigableSettingsTabs(enterprise)).toEqual(['general', 'ai', 'aiEngineer', 'prompts', 'keyboard', 'mappedKeys', 'highlighting', 'enrichment', 'documents', 'clipboard'])
  })
})

describe('whenSettingsTab (commands that open a Settings tab)', () => {
  const ctx = (isEnterprise: boolean) => ({ isEnterprise }) as ActiveContext

  it('hides Trusted Host Keys, Saved Layouts and the vault in enterprise; keeps tabs both modes have', () => {
    useCapabilitiesStore.setState({ capabilities: { version: '1.0', license_tier: 'enterprise', features: [] } })
    for (const tab of ['hostKeys', 'layouts', 'security', 'recordings', 'sessionLogs', 'snippets'] as const) {
      expect(whenSettingsTab(tab)(ctx(true))).toBe(false)
      expect(whenSettingsTab(tab)(ctx(false))).toBe(true)
    }
    expect(whenSettingsTab('mappedKeys')(ctx(true))).toBe(true)
  })
})

import { integrationsTabSections, generalSettingShown } from '../settingsTabs'
import { setFeaturesForTests } from '../../features/store'
import { FEATURES, type FeatureId } from '../../features/registry'

describe('settings tabs follow the feature switches', () => {
  const CORE = ['general', 'features', 'keyboard', 'mappedKeys', 'profiles', 'jumpHosts', 'security', 'hostKeys', 'enterprise']
  const OWN_TABS: Record<FeatureId, string[]> = {
    ai: ['ai', 'aiEngineer', 'prompts'],
    enrichment: ['enrichment'],
    integrations: ['integrations'],
    nso: ['integrations'],
    custom_actions: ['customCommands'],
    apis: [],
    workspaces: ['workspaces'],
    scripts: [],
    topology: [],
    mops: [],
    docs: ['documents'],
    recording: ['recordings', 'sessionLogs', 'troubleshooting'],
    sftp: [],
    tunnels: ['tunnels'],
    snippets: ['snippets'],
    scratchpad: [],
    highlighting: ['highlighting'],
    clipboard_history: ['clipboard'],
    layouts: ['layouts'],
    remote_agents: [],
  }

  it('with every feature off, local mode lists only the core tabs', () => {
    setFeaturesForTests('none')
    expect(tabs(standalone)).toEqual(CORE)
  })

  it.each(FEATURES.map(f => f.id))('%s brings back exactly its own tabs', (id) => {
    setFeaturesForTests({ [id]: true })
    expect(tabs(standalone).filter(t => !CORE.includes(t)).sort()).toEqual([...OWN_TABS[id]].sort())
  })

  it('every tab is core or belongs to a feature', () => {
    const owned = new Set([...CORE, 'account', ...Object.values(OWN_TABS).flat()])
    expect(SETTINGS_TABS.map(t => t.tab).filter(t => !owned.has(t))).toEqual([])
  })

  it('enterprise tab availability is unchanged by the switches', () => {
    setFeaturesForTests('none')
    expect(tabs(enterprise)).toEqual(['general', 'ai', 'aiEngineer', 'prompts', 'keyboard', 'mappedKeys', 'highlighting', 'enrichment', 'documents', 'clipboard', 'enterprise', 'account'])
  })

  it('search and the AI cannot reach the tab of a feature that is off', () => {
    setFeaturesForTests('none')
    expect(settingsTabsMatching('tunnel', standalone)).toEqual(new Set())
    expect(aiNavigableSettingsTabs(standalone)).toEqual(['general', 'features', 'keyboard', 'mappedKeys', 'profiles', 'jumpHosts', 'security', 'hostKeys'])
  })

  it('the Integrations tab shows only the sections whose feature is on', () => {
    const on = (...ids: FeatureId[]) => (id: FeatureId) => ids.includes(id)
    expect(integrationsTabSections('sources', on('nso'))).toEqual({ sources: false, nso: true, data: false })
    expect(integrationsTabSections('sources', on('integrations'))).toEqual({ sources: true, nso: false, data: false })
    expect(integrationsTabSections('sources', on('integrations', 'nso'))).toEqual({ sources: true, nso: true, data: false })
    // Session import/export and Backup are core: shown on General whatever is on.
    expect(integrationsTabSections('data', on())).toEqual({ sources: false, nso: false, data: true })
  })

  it('General hides Hover Lookups without the hover-lookups feature and keeps everything else', () => {
    const on = (...ids: FeatureId[]) => (id: FeatureId) => ids.includes(id)
    expect(generalSettingShown('terminal.hoverLookups', on())).toBe(false)
    expect(generalSettingShown('terminal.hoverLookups', on('enrichment'))).toBe(true)
    expect(generalSettingShown('fontSize', on())).toBe(true)
  })
})
