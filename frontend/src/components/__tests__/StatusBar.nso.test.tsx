import { render, screen, cleanup } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('../../api/mcp', () => ({ listMcpServers: vi.fn(async () => []), connectMcpServer: vi.fn() }))
vi.mock('../../hooks/useMode', () => ({ useMode: () => ({ isEnterprise: false, controllerUrl: null }) }))
vi.mock('../../api/client', async () => {
  const actual = await vi.importActual<typeof import('../../api/client')>('../../api/client')
  return { ...actual, getRemoteAgentHost: () => null }
})

import StatusBar from '../StatusBar'
import { useNsoStatusStore } from '../../stores/nsoStatusStore'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('netstacks-settings', JSON.stringify({ 'integrations.nsoEnabled': true }))
  useNsoStatusStore.setState({ sources: [{ id: 'a', name: 'Lab' }] as never, servers: {} })
})
afterEach(() => cleanup())

describe('StatusBar NSO item', () => {
  it('sits in the left section of the status bar', () => {
    render(<QueryClientProvider client={new QueryClient()}><StatusBar connectedCount={0} /></QueryClientProvider>)
    const nso = screen.getByTestId('status-bar-nso')
    expect(nso.closest('.status-bar-left')).not.toBeNull()
  })
})
