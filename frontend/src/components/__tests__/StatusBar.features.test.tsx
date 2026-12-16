import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const mocks = vi.hoisted(() => ({ mode: { isEnterprise: false, controllerUrl: null as string | null } }))
vi.mock('../../api/mcp', () => ({ listMcpServers: vi.fn().mockResolvedValue([]), connectMcpServer: vi.fn() }))
vi.mock('../../hooks/useMode', () => ({ useMode: () => mocks.mode }))
vi.mock('../../api/client', async () => {
  const actual = await vi.importActual<typeof import('../../api/client')>('../../api/client')
  return { ...actual, getRemoteAgentHost: () => null }
})

import StatusBar from '../StatusBar'
import { setFeaturesForTests } from '../../features/store'
import type { FeatureId } from '../../features/registry'

const renderBar = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StatusBar
        connectedCount={0}
        activeView="sessions"
        onOpenScratchpad={() => {}}
        onQuickLook={() => {}}
        onStartTroubleshootingSession={() => {}}
      />
    </QueryClientProvider>,
  )

const item = (text: string) =>
  Array.from(document.querySelectorAll<HTMLElement>('.status-bar-item span')).find(e => e.textContent === text) ?? null

// What each optional item shows; absent from the bar when its feature is off.
const ITEMS: [FeatureId, () => HTMLElement | null][] = [
  ['snippets', () => item('Snippets')],
  ['tunnels', () => item('Tunnels')],
  ['scratchpad', () => item('Scratch')],
  ['apis', () => item('Calls')],
  ['ai', () => item('Prompts')],
  ['ai', () => item('AI Highlights')],
  ['docs', () => screen.queryByLabelText('Quick Look: Notes')],
  ['recording', () => document.querySelector<HTMLElement>('.status-bar-troubleshoot-start')],
]

describe('StatusBar follows the feature switches', () => {
  beforeEach(() => { localStorage.clear(); mocks.mode.isEnterprise = false })

  it('with every feature on, every optional item is there', () => {
    setFeaturesForTests('all')
    renderBar()
    for (const [feature, find] of ITEMS) expect(find(), feature).not.toBeNull()
  })

  it('with every feature off, none of the optional items is there and the core items stay', () => {
    setFeaturesForTests('none')
    renderBar()
    for (const [feature, find] of ITEMS) expect(find(), feature).toBeNull()
    expect(screen.getByLabelText('Settings')).toBeInTheDocument()
    expect(screen.getByLabelText('Command Palette')).toBeInTheDocument()
  })

  it.each(['snippets', 'tunnels', 'scratchpad', 'apis', 'ai', 'docs', 'recording'] as const)('%s brings back only its own items', (id) => {
    setFeaturesForTests({ [id]: true })
    renderBar()
    for (const [feature, find] of ITEMS) {
      if (feature === id) expect(find(), feature).not.toBeNull()
      else expect(find(), feature).toBeNull()
    }
  })
})
