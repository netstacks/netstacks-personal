/**
 * Which feature (Settings → Features) each command belongs to. A command of
 * a feature that is off is absent from the palette, the menus and the
 * keyboard, and dispatching it does nothing.
 */
import type { FeatureId } from '../features/registry'
import { featureOn, localFeatureOn } from '../features/store'
import { MENU_ID_TO_COMMAND } from './menuIds'
import type { MenuEntry } from './menuModel'

const BY_ID: Readonly<Record<string, readonly FeatureId[]>> = {
  'view.toggle-ai-panel': ['ai'],
  'navigation.view-agents': ['ai'],
  'file.new-mop': ['mops'],
  'navigation.view-changes': ['mops'],
  'navigation.view-topology': ['topology'],
  'navigation.view-docs': ['docs'],
  'file.new-document': ['docs'],
  // One sidebar view, three independent sections.
  'navigation.view-workspaces': ['workspaces', 'apis', 'scripts'],
  'tools.nso': ['nso'],
  'tools.quick-actions': ['apis'],
  'tools.api-new-request': ['apis'],
  'tools.snippets': ['snippets'],
  'tools.scratchpad': ['scratchpad'],
  'tools.layouts': ['layouts'],
  'tools.recordings': ['recording'],
  'tools.session-logs': ['recording'],
  'session.start-troubleshooting': ['recording'],
  'edit.clipboard-history': ['clipboard_history'],
  'edit.clipboard-import': ['clipboard_history'],
  'workspace.deployRemoteAgent': ['remote_agents'],
  'workspace.openRemoteWindow': ['remote_agents'],
  // The palette's older (prop-sourced) entries.
  'view-topology': ['topology'],
  'view-docs': ['docs'],
  'ai-chat': ['ai'],
  'ai-overlay': ['ai'],
  'ai-generate-script': ['ai'],
  'new-script': ['scripts'],
  'start-troubleshooting': ['recording'],
  'end-troubleshooting': ['recording'],
}

const BY_PREFIX: readonly (readonly [string, FeatureId])[] = [
  ['ai.', 'ai'],
  ['mop.', 'mops'],
  ['topology.', 'topology'],
  ['document.', 'docs'],
  ['sftp.', 'sftp'],
  ['workspace.', 'workspaces'],
]

const NONE: readonly FeatureId[] = []

/** The features a command serves; empty = core. */
export function commandFeatures(commandId: string): readonly FeatureId[] {
  const exact = BY_ID[commandId]
  if (exact) return exact
  const prefixed = BY_PREFIX.find(([prefix]) => commandId.startsWith(prefix))
  return prefixed ? [prefixed[1]] : NONE
}

// NSO exists only in local mode; everything else follows the usual rule
// (enterprise: the Controller decides, so nothing is hidden here).
const on = (id: FeatureId): boolean => (id === 'nso' ? localFeatureOn(id) : featureOn(id))

/** True while the command is core or any feature it serves is on. */
export function commandVisible(commandId: string, feature?: FeatureId): boolean {
  if (feature) return on(feature)
  const features = commandFeatures(commandId)
  return features.length === 0 || features.some(on)
}

/** A menu's entries without those of off features, separators tidied. */
export function visibleMenuEntries(entries: readonly MenuEntry[]): MenuEntry[] {
  const kept = entries.filter(e => e.kind !== 'command' || commandVisible(e.commandId))
  const tidy: MenuEntry[] = []
  for (const entry of kept) {
    if (entry.kind === 'separator' && (tidy.length === 0 || tidy[tidy.length - 1].kind === 'separator')) continue
    tidy.push(entry)
  }
  while (tidy.length > 0 && tidy[tidy.length - 1].kind === 'separator') tidy.pop()
  return tidy
}

/** Native menu item ids (src-tauri build_menu) to leave out of the menu. */
export function hiddenMenuIds(): string[] {
  return Object.entries(MENU_ID_TO_COMMAND)
    .filter(([, commandId]) => !commandVisible(commandId))
    .map(([menuId]) => menuId)
}

/** Keyboard actions handled outside the command registry, by feature. */
const SHORTCUT_FEATURES: Readonly<Record<string, FeatureId>> = {
  aiChat: 'ai',
  toggleAiChatPanel: 'ai',
  aiOverlay: 'ai',
  aiGenerateScript: 'ai',
  runScript: 'scripts',
  quickLookNotes: 'docs',
  quickLookTemplates: 'docs',
  quickLookOutputs: 'docs',
  newDocument: 'docs',
  startTroubleshooting: 'recording',
  scratchpadOpen: 'scratchpad',
  clipboardHistory: 'clipboard_history',
}

/** False while the keyboard action's feature is off: the key does nothing. */
export function shortcutAllowed(action: string): boolean {
  const feature = SHORTCUT_FEATURES[action]
  return feature === undefined || on(feature)
}

/**
 * Wrap a keyboard handler so it does nothing while its feature is off. The
 * handler's own result is passed on: `false` means "not handled", and the
 * keyboard hook then lets the key reach the focused element (the same answer
 * is given when the feature is off).
 */
export function guardShortcut(action: string, handler: () => void | boolean): () => void | boolean {
  return () => (shortcutAllowed(action) ? handler() : false)
}
