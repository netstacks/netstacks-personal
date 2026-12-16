import type { FeatureId } from '../features/registry'
import type { FeatureName } from '../types/capabilities'
import { featureOn } from '../features/store'

type On = (id: FeatureId) => boolean

/** The one place the terminal's right-click menu asks which groups to show. */
export function terminalMenuGroups(on: On): {
  ai: boolean
  logging: boolean
  recording: boolean
  saveToDocs: boolean
  traceroute: boolean
  customActions: boolean
  snmpQuickLook: boolean
} {
  return {
    ai: on('ai'),
    logging: on('recording'),
    recording: on('recording'),
    saveToDocs: on('docs'),
    traceroute: on('topology'),
    customActions: on('custom_actions'),
    // Core: the SNMP routes are core.
    snmpQuickLook: true,
  }
}

/** What the terminal fetches, registers or installs in the background. */
export function terminalLookups(on: On): {
  customActions: boolean
  enrichPopup: boolean
  userHighlighting: boolean
  aiAssist: boolean
} {
  return {
    customActions: on('custom_actions'),
    enrichPopup: on('enrichment'),
    userHighlighting: on('highlighting'),
    aiAssist: on('ai'),
  }
}

// The Controller capability each terminal group answered to before the
// switches existed; groups that were never gated stay always-on in enterprise.
const ENTERPRISE_CAPABILITY: Partial<Record<FeatureId, FeatureName>> = {
  recording: 'local_session_recording',
  custom_actions: 'local_integrations',
}

/** Current value of a switch for the terminal (enterprise: the Controller decides). */
export const terminalFeatureOn: On = (id) => featureOn(id, ENTERPRISE_CAPABILITY[id])

/** The feature a custom action's type needs besides Custom actions itself. */
export function customActionTypeFeature(actionType: string | undefined): FeatureId | null {
  if (actionType === 'script') return 'scripts'
  if (actionType === 'quick_action') return 'apis'
  return null
}
