/**
 * Optional features. Everything outside the core (terminal, sessions, vault,
 * settings) is one of these, off until the user turns it on in
 * Settings → Features.
 *
 * To add a feature: add it here and in `agent/src/features.rs` (same id, same
 * order), assign its agent routes in `route_owner`, and tag its tabs,
 * commands and settings tab with the id.
 */
export const FEATURES = [
  { id: 'ai', name: 'AI', description: 'Chat, agents, terminal suggestions, MCP servers and prompts. When off, no AI model is ever called.' },
  { id: 'enrichment', name: 'Hover lookups', description: 'Look up detected addresses and names in your own sources when you hover or right-click.' },
  { id: 'integrations', name: 'Integrations', description: 'NetBox, LibreNMS, the NetStacks crawler and email.' },
  { id: 'nso', name: 'Cisco NSO', description: 'Browse NSO devices and services, and use NSO steps in MOPs.' },
  { id: 'custom_actions', name: 'Custom actions', description: 'Your own right-click actions on text detected in the terminal.' },
  { id: 'apis', name: 'API client', description: 'Saved API resources, requests and quick calls.' },
  { id: 'workspaces', name: 'Workspaces', description: 'Open a folder with a file tree, editors, git and terminals.' },
  { id: 'scripts', name: 'Python scripts', description: 'Write and run Python scripts against your sessions.' },
  { id: 'topology', name: 'Topology', description: 'Discover and draw network maps, with live device and link detail.' },
  { id: 'mops', name: 'MOPs', description: 'Plan, review and run changes step by step, with pre-checks and rollback.' },
  { id: 'docs', name: 'Documents', description: 'Notes, saved outputs and templates.' },
  { id: 'recording', name: 'Recording and logs', description: 'Record sessions, log terminal output and capture troubleshooting sessions.' },
  { id: 'sftp', name: 'SFTP', description: 'Browse and edit files on a device over SFTP.' },
  { id: 'tunnels', name: 'Tunnels', description: 'Saved SSH port forwards that can start with the app.' },
  { id: 'snippets', name: 'Snippets', description: 'Saved commands you can send to a terminal.' },
  { id: 'scratchpad', name: 'Scratchpad', description: 'A quick notes tab that stays between sessions.' },
  { id: 'highlighting', name: 'Highlighting', description: 'Your own colour rules for terminal output.' },
  { id: 'clipboard_history', name: 'Clipboard history', description: 'Keep what you copy from terminals, with secrets scrubbed.' },
  { id: 'layouts', name: 'Layouts', description: 'Save and reopen arrangements of tabs and panes.' },
  { id: 'remote_agents', name: 'Remote agents', description: 'Run the NetStacks agent on a remote host and open a window onto it.' },
] as const satisfies readonly { id: string; name: string; description: string }[]

export type FeatureId = (typeof FEATURES)[number]['id']
export type FeatureDef = { id: FeatureId; name: string; description: string }
export type FeatureValues = Record<FeatureId, boolean>

export function featureName(id: FeatureId): string {
  return FEATURES.find(f => f.id === id)?.name ?? id
}

/** The message shown wherever something needs a feature that is off. */
export function turnOnHint(id: FeatureId): string {
  return `Turn on ${featureName(id)} in Settings → Features`
}

export function allFeatures(value: boolean): FeatureValues {
  return Object.fromEntries(FEATURES.map(f => [f.id, value])) as FeatureValues
}
