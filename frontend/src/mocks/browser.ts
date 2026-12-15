import { setupWorker } from 'msw/browser'
import { handlers } from './handlers'
import { installTestHooks } from './testHooks'

const worker = setupWorker(...handlers)

// Agent traffic without a fixture fails loudly; static assets (Vite, app-config.json) pass through.
export async function startMockBackend(): Promise<void> {
  // ?nso=1 turns the Cisco NSO integration on (mock NSO servers in ./nso.ts).
  if (new URLSearchParams(location.search).get('nso') === '1') {
    const key = 'netstacks-settings'
    const current = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>
    localStorage.setItem(key, JSON.stringify({ ...current, 'integrations.nsoEnabled': true }))
  }
  await worker.start({
    quiet: true,
    onUnhandledRequest(request, print) {
      const { protocol, pathname } = new URL(request.url)
      if (pathname.startsWith('/api/') || pathname.startsWith('/lsp/') || protocol.startsWith('ws')) print.error()
    },
  })
  installTestHooks()
}
