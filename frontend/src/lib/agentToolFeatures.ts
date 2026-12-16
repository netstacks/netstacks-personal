/**
 * Which feature (Settings → Features) an AI agent tool belongs to. A tool of
 * a feature that is off is not offered to the model.
 */
import type { FeatureId } from '../features/registry'
import { TOOL_REGISTRY } from './agentTools'
import { isTopologyTool } from './topologyAITools'

const CATEGORY_FEATURES: Readonly<Record<string, FeatureId>> = {
  documents: 'docs',
  'change-control': 'mops',
  mop: 'mops',
  'neighbor-discovery': 'topology',
  netbox: 'integrations',
  librenms: 'integrations',
  'netstacks-crawler': 'integrations',
  nso: 'nso',
}

// Tools whose category is shared with tools of another (or no) feature.
const NAME_FEATURES: Readonly<Record<string, FeatureId>> = {
  send_email: 'integrations',
  propose_integration: 'integrations',
  create_integration_source: 'integrations',
  onboard_devices: 'integrations',
  list_api_resources: 'apis',
  call_api_resource: 'apis',
  propose_api_resource: 'apis',
  update_topology_device: 'topology',
  navigate_to_topology: 'topology',
  navigate_to_mop: 'mops',
}

const CATEGORY_OF = new Map(TOOL_REGISTRY.map(t => [t.name, t.category as string]))

/** Names of the document tools (for tests and callers that list them). */
export const AGENT_TOOL_CATALOG_DOCUMENT_NAMES: readonly string[] =
  TOOL_REGISTRY.filter(t => (t.category as string) === 'documents').map(t => t.name)

/** The feature a tool needs; null = always offered. */
export function toolFeature(name: string): FeatureId | null {
  const byName = NAME_FEATURES[name]
  if (byName) return byName
  const category = CATEGORY_OF.get(name)
  if (category && CATEGORY_FEATURES[category]) return CATEGORY_FEATURES[category]
  // Tools outside the registry (served by the agent / Controller) by family prefix.
  if (name.startsWith('nso_')) return 'nso'
  if (name.startsWith('netbox_') || name.startsWith('librenms_') || name.startsWith('netstacks_crawler_')) return 'integrations'
  if (isTopologyTool(name)) return 'topology'
  return null
}

/** The tools whose feature is on. */
export function toolsForFeatures<T extends { name: string }>(tools: readonly T[], on: (id: FeatureId) => boolean): T[] {
  return tools.filter(t => {
    const feature = toolFeature(t.name)
    return feature === null || on(feature)
  })
}
