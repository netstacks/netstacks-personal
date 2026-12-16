import type { FeatureId } from './registry'
import { getCurrentMode } from '../api/client'
import { useFeatureStore } from './store'

/** Every kind of tab the app can open. */
export const TAB_TYPES = [
  'terminal', 'document', 'topology', 'device-detail', 'link-detail', 'mop', 'nso', 'sftp-editor', 'script',
  'api-response', 'api-request', 'settings', 'incident-detail', 'alert-detail', 'backup-history', 'workspace',
  'scratchpad', 'agent-run', 'ai-chat',
] as const

export type TabType = (typeof TAB_TYPES)[number]

/** The feature a tab belongs to; null = core (or enterprise-only, where the Controller decides). */
const TAB_FEATURES: Readonly<Record<TabType, FeatureId | null>> = {
  terminal: null,
  settings: null,
  document: 'docs',
  topology: 'topology',
  'device-detail': 'topology',
  'link-detail': 'topology',
  'backup-history': 'topology',
  mop: 'mops',
  nso: 'nso',
  'sftp-editor': 'sftp',
  script: 'scripts',
  'api-request': 'apis',
  'api-response': 'apis',
  workspace: 'workspaces',
  scratchpad: 'scratchpad',
  'agent-run': 'ai',
  'ai-chat': 'ai',
  'incident-detail': null,
  'alert-detail': null,
}

export function tabFeature(type: TabType): FeatureId | null {
  return TAB_FEATURES[type]
}

/** The features a sidebar view serves; null = core or a plugin view. */
const VIEW_FEATURES: Readonly<Record<string, FeatureId | readonly FeatureId[]>> = {
  topology: 'topology',
  docs: 'docs',
  changes: 'mops',
  agents: 'ai',
  'nso-services': 'nso',
  sftp: 'sftp',
  // One view, three independent sections.
  workspaces: ['workspaces', 'apis', 'scripts'],
}

export function viewFeature(view: string): FeatureId | readonly FeatureId[] | null {
  return VIEW_FEATURES[view] ?? null
}

/** A view is available while any feature it serves is on. */
export function viewAvailable(view: string, on: (id: FeatureId) => boolean): boolean {
  const feature = viewFeature(view)
  if (feature === null) return true
  return typeof feature === 'string' ? on(feature) : feature.some(on)
}

/** The sections of the Workspaces view, each behind its own feature. */
export function workspaceSections(on: (id: FeatureId) => boolean): { workspaces: boolean; scripts: boolean; api: boolean } {
  return { workspaces: on('workspaces'), scripts: on('scripts'), api: on('apis') }
}

/**
 * The open tabs that must close because their feature is off. Nothing while
 * the switches are still loading, and nothing in enterprise mode.
 */
export function tabsToClose<T extends { type: TabType }>(tabs: readonly T[]): T[] {
  const values = useFeatureStore.getState().values
  if (values === null || getCurrentMode() === 'enterprise') return []
  return tabs.filter(tab => {
    const feature = tabFeature(tab.type)
    return feature !== null && values[feature] !== true
  })
}
