import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render as rtlRender, screen, cleanup, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactElement } from 'react'

// The whole app in local mode, rendered with feature switches off and on:
// every optional surface must follow its switch, and a feature that is off
// must not be asked anything on the agent.
const env = vi.hoisted(() => ({ enterprise: false }))

vi.mock('../api/client', () => {
  const http = {
    get: vi.fn().mockResolvedValue({ data: [] }),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
    delete: vi.fn().mockResolvedValue({ data: {} }),
    defaults: { headers: { common: {} } },
    interceptors: { request: { use: vi.fn(), eject: vi.fn() }, response: { use: vi.fn(), eject: vi.fn() } },
  }
  const client = () => ({
    http,
    mode: env.enterprise ? 'enterprise' : 'standalone',
    hasEnterpriseFeatures: env.enterprise,
    baseUrl: 'https://controller.test',
    wsUrl: (path: string) => `wss://controller.test${path}`,
    wsUrlWithAuth: (path: string) => `wss://controller.test${path}?token=test`,
  })
  return {
    initializeClient: vi.fn(),
    getClient: client,
    getCurrentMode: () => (env.enterprise ? 'enterprise' : 'standalone'),
    isClientInitialized: () => true,
    getRemoteAgentHost: () => null,
    _resetClientForTesting: vi.fn(),
  }
})
vi.mock('../hooks/useMode', () => ({
  useMode: () => ({
    mode: env.enterprise ? 'enterprise' : 'standalone',
    isEnterprise: env.enterprise,
    isStandalone: !env.enterprise,
    hasEnterpriseFeatures: env.enterprise,
    isInitialized: true,
    controllerUrl: env.enterprise ? 'https://controller.test' : null,
  }),
}))
// Nobody is signed in at start: the auth check finds no session.
vi.mock('../api/auth', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/auth')>(),
  getCurrentUser: vi.fn().mockRejectedValue(new Error('401')),
  logout: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>()
  return { ...actual, default: { ...actual.default, get: vi.fn().mockResolvedValue({ data: {} }) } }
})
// The user's preferences: only the scope matters here.
vi.mock('../lib/userPreferences', async () => {
  const { setUserScope, clearUserScope } = await import('../lib/userScope')
  return {
    loadUserPreferences: async (controllerUrl: string, userId: string) => setUserScope(controllerUrl, userId),
    releaseUserPreferences: () => clearUserScope(),
  }
})
vi.mock('../components/auth/LoginScreen', () => ({ LoginScreen: () => <div>Sign in</div> }))
vi.mock('../components/VaultUnlockGate', () => ({ default: ({ children }: { children: ReactElement }) => children }))
// Enterprise panels list Controller data this stub doesn't model.
vi.mock('../components/EnterpriseDevicePanel', () => ({ default: () => null }))
vi.mock('../components/HostKeyPromptModal', () => ({ default: () => null }))
vi.mock('../components/InteractionPanel', () => ({ default: () => null }))

import AppShell from '../AppShell'
import { getClient } from '../api/client'
import { setFeaturesForTests } from '../features/store'
import { FEATURES, type FeatureId } from '../features/registry'
import { visibleCommands } from '../commands/registry'
import { commandFeatures } from '../commands/commandFeatures'

function render(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return rtlRender(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

// Request paths owned by a feature (mirrors route_owner in agent/src/features.rs).
const OWNED: [string, FeatureId][] = [
  ['/ai/', 'ai'], ['/agent-definitions', 'ai'], ['/ai-conversations', 'ai'], ['/tasks', 'ai'], ['/task-approvals', 'ai'],
  ['/task-interactions', 'ai'], ['/mcp', 'ai'], ['/quick-prompts', 'ai'], ['/docs-kb', 'ai'], ['/device-memory', 'ai'],
  ['/mop', 'mops'], ['/snapshots', 'mops'], ['/changes', 'mops'],
  ['/recordings', 'recording'], ['/terminals', 'recording'], ['/logs', 'recording'],
  ['/snippets', 'snippets'], ['/highlight-rules', 'highlighting'], ['/custom-commands', 'custom_actions'],
  ['/nso', 'nso'], ['/workspace', 'workspaces'], ['/lsp', 'workspaces'], ['/scripts', 'scripts'],
  ['/topolog', 'topology'], ['/tunnels', 'tunnels'], ['/docs', 'docs'],
  ['/api-resources', 'apis'], ['/quick-actions', 'apis'],
  ['/netbox', 'integrations'], ['/librenms', 'integrations'], ['/netstacks-crawler', 'integrations'], ['/smtp', 'integrations'],
  ['/sftp', 'sftp'], ['/enrich', 'enrichment'], ['/layouts', 'layouts'], ['/remote-agents', 'remote_agents'],
  ['/clips', 'clipboard_history'],
]
// Per-session sub-resources that belong to a feature (`/sessions/:id/<name>`).
const SESSION_OWNED: [string, FeatureId][] = [
  ['snippets', 'snippets'], ['highlight-rules', 'highlighting'], ['nso-link', 'nso'], ['device-memory', 'ai'],
]
function ownerOf(path: string): FeatureId | null {
  const sub = /^\/sessions\/[^/]+\/([^/?]+)/.exec(path)?.[1]
  const bySession = sub ? SESSION_OWNED.find(([name]) => name === sub)?.[1] : undefined
  return bySession ?? OWNED.find(([prefix]) => path.startsWith(prefix))?.[1] ?? null
}

// Sidebar entries each feature adds (the workspaces view serves three features).
const NAV: Partial<Record<FeatureId, string>> = {
  topology: 'Network Topology', docs: 'Documents', mops: 'Changes', ai: 'Agents', nso: 'NSO Services',
  workspaces: 'Workspaces', apis: 'Workspaces', scripts: 'Workspaces',
}
const NAV_ORDER = ['Sessions', 'Network Topology', 'Documents', 'Changes', 'Agents', 'NSO Services', 'Workspaces']

// Status-bar entries each feature adds.
const STATUS: Partial<Record<FeatureId, string[]>> = {
  recording: ['Troubleshoot'], tunnels: ['Tunnels'], snippets: ['Snippets'], ai: ['Prompts', 'AI Highlights'],
  apis: ['Calls'], scratchpad: ['Scratch'],
}
const OPTIONAL_STATUS = Object.values(STATUS).flat()

async function mount(values: Parameters<typeof setFeaturesForTests>[0]) {
  const http = getClient().http
  for (const m of [http.get, http.post, http.put, http.delete]) vi.mocked(m).mockClear()
  setFeaturesForTests(values)
  render(<AppShell />)
  const bar = await screen.findByTestId('activity-bar')
  // Let mount-time fetches and polls start.
  await act(async () => { await new Promise(r => setTimeout(r, 300)) })
  const nav = Array.from(bar.querySelectorAll('button'))
    .map(b => b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent || '')
    .filter(label => !label.startsWith('Settings'))
  const statusText = Array.from(document.querySelectorAll('.status-bar-item')).map(b => b.textContent || '')
  const status = OPTIONAL_STATUS.filter(name => statusText.some(t => t.includes(name)))
  const optionalCommands = visibleCommands().map(c => c.id).filter(id => commandFeatures(id).length > 0)
  const requested = [...new Set([http.get, http.post, http.put, http.delete]
    .flatMap(m => vi.mocked(m).mock.calls.map(c => String(c[0]))))]
  return { nav, status, optionalCommands, requested }
}

describe('the app follows the feature switches', () => {
  beforeEach(() => { env.enterprise = false; Element.prototype.scrollIntoView = vi.fn() })
  afterEach(() => cleanup())

  it('with every feature off the app shows the core only and asks no feature anything', async () => {
    const app = await mount('none')
    expect(app.nav).toEqual(['Sessions'])
    expect(app.status).toEqual([])
    expect(app.optionalCommands).toEqual([])
    expect(app.requested.filter(p => ownerOf(p) !== null)).toEqual([])
    // Core is still there.
    expect(visibleCommands().map(c => c.id)).toEqual(expect.arrayContaining(['file.new-session', 'app.settings', 'view.command-palette']))
    expect(document.querySelector('.status-bar-item[aria-label="Settings"]')).not.toBeNull()
  })

  it('with every feature on nothing is missing', async () => {
    const app = await mount('all')
    expect(app.nav).toEqual(NAV_ORDER)
    expect([...app.status].sort()).toEqual([...OPTIONAL_STATUS].sort())
    expect([...app.optionalCommands].sort()).toEqual([
      'ai.mcp-servers', 'ai.memory', 'ai.settings', 'ai.toggle-chat', 'edit.clipboard-history', 'edit.clipboard-import', 'file.new-document', 'file.new-mop',
      'mop.abort', 'mop.complete', 'mop.run-next', 'mop.save', 'mop.start',
      'navigation.view-agents', 'navigation.view-changes', 'navigation.view-docs', 'navigation.view-topology', 'navigation.view-workspaces',
      'session.start-troubleshooting', 'tools.api-new-request', 'tools.layouts', 'tools.nso', 'tools.quick-actions', 'tools.recordings',
      'tools.scratchpad', 'tools.session-logs', 'tools.snippets', 'view.toggle-ai-panel',
      'workspace.deployRemoteAgent', 'workspace.openRemoteWindow',
    ])
  })

  it.each(FEATURES.map(f => f.id))('turning on only %s adds only its own surfaces', async (id) => {
    const app = await mount({ [id]: true })
    expect(app.nav).toEqual(NAV_ORDER.filter(label => label === 'Sessions' || label === NAV[id]))
    expect([...app.status].sort()).toEqual([...(STATUS[id] ?? [])].sort())
    for (const command of app.optionalCommands) expect(commandFeatures(command), command).toContain(id)
    // Nothing is asked of any other feature.
    expect(app.requested.filter(p => ownerOf(p) !== null && ownerOf(p) !== id)).toEqual([])
  })

  it('Changes shows with MOPs on and Documents off', async () => {
    const app = await mount({ mops: true })
    expect(app.nav).toContain('Changes')
    expect(app.nav).not.toContain('Documents')
  })

  it('the welcome screen points at Settings → Features and opens it', async () => {
    await mount('none')
    const link = document.querySelector<HTMLElement>('.welcome-link')
    expect(link).not.toBeNull()
    await act(async () => { link!.click() })
    // The Features page lists every feature by name.
    expect(await screen.findByText('Python scripts')).toBeInTheDocument()
    expect(screen.getByText('Clipboard history')).toBeInTheDocument()
  })

  it('knows which feature owns a request path', () => {
    expect(ownerOf('/clips')).toBe('clipboard_history')
    expect(ownerOf('/sessions/s1/snippets')).toBe('snippets')
    expect(ownerOf('/sessions/s1/highlight-rules/effective')).toBe('highlighting')
    expect(ownerOf('/sessions/s1/nso-link')).toBe('nso')
    expect(ownerOf('/sessions/s1/device-memory')).toBe('ai')
    expect(ownerOf('/sessions/s1')).toBeNull()
    expect(ownerOf('/sessions')).toBeNull()
  })

  it('copying text with every feature off asks the agent nothing', async () => {
    await mount('none')
    const http = getClient().http
    vi.mocked(http.post).mockClear()
    const { copyToClipboard } = await import('../lib/clipboard')
    await act(async () => { await copyToClipboard('show version', { source: 'app-copy' }).catch(() => undefined) })
    expect(vi.mocked(http.post).mock.calls.map(c => String(c[0])).filter(p => ownerOf(p) !== null)).toEqual([])
  })
})
