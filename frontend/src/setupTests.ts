import '@testing-library/jest-dom'
import { beforeEach } from 'vitest'

// Every optional feature is on in tests unless a test says otherwise, so a
// test of one feature does not have to switch it on first. Tests of the
// switches themselves call setFeaturesForTests('none') or a subset.
// Imported inside the hook, not at the top: a top-level import would load the
// API client and stores before a test file's own vi.mock of them applies.
beforeEach(async () => {
  const { setFeaturesForTests } = await import('./features/store')
  setFeaturesForTests('all')
})

// Mock DOM APIs that Monaco expects but jsdom doesn't implement.
// defineProperty avoids the `as any` cast — window.matchMedia is a
// read-only getter in TS's Window type but we genuinely need to override
// it for tests, so go through the descriptor API instead.
document.queryCommandSupported = () => false
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  configurable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  }),
})
