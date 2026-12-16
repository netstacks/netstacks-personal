// Which Settings tabs exist in the current mode. The one source of truth for
// the Settings sidebar, the tab bodies it renders, cross-tab search and the
// tabs the AI may open (navigate_to_settings). A tab that is not available is
// never rendered: its body calls backends the mode does not have (standalone
// tabs hit sidecar-only routes such as /vault/* and /tunnels on the Controller).

import type { SettingsTab } from '../types/settingsTab'
import type { FeatureName } from '../types/capabilities'
import type { WhenPredicate } from '../commands/types'
import { useCapabilitiesStore } from '../stores/capabilitiesStore'
import { isRemoteAgentWindow } from './remoteWindow'
import { switchOn } from '../features/store'
import type { FeatureId } from '../features/registry'

export interface SettingsTabAvailability {
  isEnterprise: boolean
  hasFeature: (name: FeatureName) => boolean
}

export interface SettingsTabEntry {
  tab: SettingsTab
  label: string
  /** Cross-tab search terms */
  keywords: string[]
  /** Whether the tab exists in this mode; absent = every mode */
  available?: (a: SettingsTabAvailability) => boolean
  /** The optional feature the tab belongs to (any of several); absent = core. */
  feature?: FeatureId | readonly FeatureId[]
}

const standaloneOnly = (a: SettingsTabAvailability) => !a.isEnterprise

/** Sidebar order. */
export const SETTINGS_TABS: readonly SettingsTabEntry[] = [
  { tab: 'general', label: 'General', keywords: ['font', 'size', 'family', 'theme', 'terminal', 'editor', 'copy', 'select', 'appearance', 'status bar', 'panels', 'weight', 'ssh', 'host key', 'known hosts'] },
  // The switches belong to the local agent: the Controller decides in
  // enterprise mode, and a remote window follows the app that opened it.
  { tab: 'features', label: 'Features', keywords: ['feature', 'features', 'enable', 'disable', 'turn on', 'turn off', 'switch', 'optional', 'module'], available: a => !a.isEnterprise && !isRemoteAgentWindow() },
  { tab: 'ai', label: 'AI', keywords: ['ai', 'provider', 'anthropic', 'openai', 'ollama', 'openrouter', 'litellm', 'model', 'mcp', 'server', 'tools', 'agent', 'highlighting', 'token', 'sanitization', 'sanitize', 'suggestions', 'autocomplete', 'next step', 'enabled providers', 'config changes', 'configuration changes'], feature: 'ai' },
  { tab: 'aiEngineer', label: 'AI Engineer', keywords: ['ai engineer', 'profile', 'personality', 'behavior', 'vendor', 'autonomy', 'onboarding', 'safety rules', 'troubleshooting', 'verbosity'], feature: 'ai' },
  { tab: 'prompts', label: 'Prompts', keywords: ['prompt', 'custom prompt', 'system prompt'], available: a => a.hasFeature('local_custom_prompts'), feature: 'ai' },
  { tab: 'snippets', label: 'Snippets', keywords: ['snippet', 'text expansion', 'shortcut'], available: standaloneOnly, feature: 'snippets' },
  { tab: 'customCommands', label: 'Custom Actions', keywords: ['custom command', 'custom action', 'alias', 'macro', 'script'], available: a => a.hasFeature('local_integrations'), feature: 'custom_actions' },
  { tab: 'keyboard', label: 'Keyboard', keywords: ['keyboard', 'shortcut', 'keybinding', 'hotkey', 'key'] },
  { tab: 'mappedKeys', label: 'Mapped Keys', keywords: ['mapped key', 'key mapping', 'remap'] },
  { tab: 'profiles', label: 'Profiles', keywords: ['profile', 'connection', 'ssh', 'telnet'], available: standaloneOnly },
  { tab: 'jumpHosts', label: 'Jump Hosts', keywords: ['jump host', 'bastion', 'proxy', 'hop'], available: standaloneOnly },
  { tab: 'tunnels', label: 'Tunnels', keywords: ['tunnel', 'ssh tunnel', 'port forward', 'socks', 'proxy'], available: standaloneOnly, feature: 'tunnels' },
  { tab: 'highlighting', label: 'Highlighting', keywords: ['highlight', 'color', 'pattern', 'regex', 'rule'], feature: 'highlighting' },
  // Enrichment works in both modes — the Controller implements the enrichment
  // subsystem (matchers/sources/runtime) at parity with the agent.
  { tab: 'enrichment', label: 'Enrichment', keywords: ['enrichment', 'hover', 'popover', 'matcher', 'source', 'netbox', 'crawler', 'oui', 'dns', 'interface', 'mac', 'ip', 'vendor'], feature: 'enrichment' },
  // Documents auto-save targets work in both modes (client-side category resolution).
  { tab: 'documents', label: 'Documents', keywords: ['document', 'docs', 'save', 'category', 'folder', 'enrichment', 'markdown', 'snapshot', 'backup', 'mop', 'troubleshooting', 'auto-save', 'where', 'location'], feature: 'docs' },
  { tab: 'security', label: 'Security', keywords: ['security', 'vault', 'credential', 'password', 'encryption'], available: standaloneOnly },
  { tab: 'hostKeys', label: 'Trusted Hosts', keywords: ['host key', 'known hosts', 'ssh', 'tofu', 'trust', 'fingerprint', 'revoke', 'mitm'], available: standaloneOnly },
  { tab: 'recordings', label: 'Recordings', keywords: ['recording', 'asciicast', 'session', 'capture', 'playback', 'replay'], available: standaloneOnly, feature: 'recording' },
  // Saved layouts live in the local agent; the Controller has no /layouts.
  { tab: 'layouts', label: 'Layouts', keywords: ['layout', 'tab', 'split', 'arrangement', 'saved'], available: standaloneOnly, feature: 'layouts' },
  { tab: 'sessionLogs', label: 'Session Logs', keywords: ['log', 'session', 'capture', 'output', 'transcript'], available: standaloneOnly, feature: 'recording' },
  // Workspace defaults use the admin-only global /settings route on the Controller.
  { tab: 'workspaces', label: 'Workspaces', keywords: ['workspace', 'git', 'accounts', 'github', 'gitlab', 'ai', 'tool', 'auto-launch', 'terminal', 'explorer', 'default'], available: standaloneOnly, feature: 'workspaces' },
  { tab: 'integrations', label: 'Integrations', keywords: ['integration', 'netbox', 'netstacksCrawler', 'librenms', 'nso', 'cisco nso'], available: a => !a.isEnterprise && a.hasFeature('local_integrations'), feature: ['integrations', 'nso'] },
  // Troubleshooting recorder settings are localStorage-only (no Controller
  // backing), like its sibling local-recording tabs.
  { tab: 'troubleshooting', label: 'Troubleshooting', keywords: ['troubleshoot', 'recording', 'session', 'capture'], available: a => !a.isEnterprise && a.hasFeature('local_session_recording'), feature: 'recording' },
  // Clipboard history + paste hygiene — both modes (memory-only history in enterprise).
  { tab: 'clipboard', label: 'Clipboard', keywords: ['clipboard', 'clip', 'history', 'paste', 'copy', 'preset', 'transform', 'crlf', 'line ending'], feature: 'clipboard_history' },
  { tab: 'enterprise', label: 'Enterprise', keywords: ['enterprise', 'controller', 'team', 'url', 'connect', 'tls', 'certificate', 'netstacks'] },
  // Account consolidates personal auth: account info + My Credentials + SSH
  // Certificates live as sections under this single tab (TERM-01).
  { tab: 'account', label: 'Account', keywords: ['account', 'controller', 'username', 'sign out', 'logout', 'credential', 'password', 'secret', 'ssh', 'certificate', 'cert', 'ca', 'public key'], available: a => a.isEnterprise },
]

/** Tabs the AI never opens itself: connection and sign-in settings. */
const NOT_AI_NAVIGABLE: ReadonlySet<SettingsTab> = new Set(['enterprise', 'account'])

/** A tab of an optional feature shows only while that feature is on (local
 * mode; in enterprise mode `available` alone decides, as it always has). */
function tabFeatureOn(entry: SettingsTabEntry, a: SettingsTabAvailability): boolean {
  if (!entry.feature || a.isEnterprise) return true
  const ids = typeof entry.feature === 'string' ? [entry.feature] : entry.feature
  return ids.some(switchOn)
}

/** The Settings tabs that exist in this mode, in sidebar order. */
export function availableSettingsTabs(a: SettingsTabAvailability): SettingsTabEntry[] {
  return SETTINGS_TABS.filter(entry => (entry.available?.(a) ?? true) && tabFeatureOn(entry, a))
}

export function isSettingsTabAvailable(tab: SettingsTab, a: SettingsTabAvailability): boolean {
  return availableSettingsTabs(a).some(entry => entry.tab === tab)
}

/** `when` for a command that opens a Settings tab: only where the tab exists. */
export function whenSettingsTab(tab: SettingsTab): WhenPredicate {
  return (ctx) => isSettingsTabAvailable(tab, { isEnterprise: ctx.isEnterprise, hasFeature: useCapabilitiesStore.getState().hasFeature })
}

/** Settings tabs navigate_to_settings may open in this mode. */
export function aiNavigableSettingsTabs(a: SettingsTabAvailability): SettingsTab[] {
  return availableSettingsTabs(a).map(entry => entry.tab).filter(tab => !NOT_AI_NAVIGABLE.has(tab))
}

/** Available tabs whose label or keywords match a search query; null for an empty query. */
export function settingsTabsMatching(query: string, a: SettingsTabAvailability): Set<SettingsTab> | null {
  const q = query.trim().toLowerCase()
  if (!q) return null
  return new Set(availableSettingsTabs(a)
    .filter(entry => entry.label.toLowerCase().includes(q) || entry.keywords.some(kw => kw.includes(q)))
    .map(entry => entry.tab))
}

/**
 * What the Integrations component shows. It is rendered twice: on the
 * Integrations tab (`sources`: the external systems, each behind its
 * feature) and at the foot of General (`data`: session import/export and
 * Backup, which are core).
 */
export function integrationsTabSections(part: 'sources' | 'data', on: (id: FeatureId) => boolean): { sources: boolean; nso: boolean; data: boolean } {
  if (part === 'data') return { sources: false, nso: false, data: true }
  return { sources: on('integrations'), nso: on('nso'), data: false }
}

/** Options on the General tab that belong to an optional feature. */
const GENERAL_SETTING_FEATURES: Readonly<Record<string, FeatureId>> = {
  'terminal.hoverLookups': 'enrichment',
}

export function generalSettingShown(settingId: string, on: (id: FeatureId) => boolean): boolean {
  const feature = GENERAL_SETTING_FEATURES[settingId]
  return feature === undefined || on(feature)
}
