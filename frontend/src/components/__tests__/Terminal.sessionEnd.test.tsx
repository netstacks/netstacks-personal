import { render, screen, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// xterm needs a real canvas; a permissive stand-in is enough for the
// connection lifecycle under test.
const dataHandlers: Array<(d: string) => void> = []
const written: string[] = []
vi.mock('@xterm/xterm', () => {
  class FakeXTerm {
    cols = 80
    rows = 24
    options: Record<string, unknown> = {}
    element: HTMLElement | undefined = undefined
    buffer = { active: { length: 0, viewportY: 0, baseY: 0, cursorX: 0, cursorY: 0, getLine: () => undefined } }
    // Nested xterm APIs are objects, not methods — the Proxy below would hand
    // back a function for them.
    parser = {
      registerOscHandler: () => ({ dispose() {} }),
      registerCsiHandler: () => ({ dispose() {} }),
      registerDcsHandler: () => ({ dispose() {} }),
      registerEscHandler: () => ({ dispose() {} }),
    }
    modes = { mouseTrackingMode: 'none' }
    onData(cb: (d: string) => void) { dataHandlers.push(cb); return { dispose() {} } }
    writeln(line: string) { written.push(line) }
    open(container: HTMLElement) {
      this.element = document.createElement('div')
      container.appendChild(this.element)
    }
    constructor() {
      return new Proxy(this, {
        get(target, prop, receiver) {
          if (prop in target) return Reflect.get(target, prop, receiver)
          return () => ({ dispose() {} })
        },
      })
    }
  }
  return { Terminal: FakeXTerm }
})
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} proposeDimensions() { return { cols: 80, rows: 24 } } dispose() {} } }))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: class { dispose() {} } }))
vi.mock('@xterm/addon-search', () => ({ SearchAddon: class { findNext() { return false } findPrevious() { return false } clearDecorations() {} onDidChangeResults() { return { dispose() {} } } dispose() {} } }))
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class { onContextLoss() { return { dispose() {} } } clearTextureAtlas() {} dispose() {} } }))

vi.mock('../../api/client', () => {
  const http = {
    get: vi.fn(async () => ({ data: [] })),
    post: vi.fn(async () => ({ data: {} })),
    put: vi.fn(async () => ({ data: {} })),
    delete: vi.fn(async () => ({ data: {} })),
  }
  return {
    getClient: () => ({ mode: 'standalone', http, wsUrlWithAuth: (path: string) => `ws://agent.test${path}` }),
    getCurrentMode: () => 'standalone',
  }
})

import Terminal from '../Terminal'

/** Records every WebSocket the terminal opens — the connect API under test. */
const sockets: string[] = []
const instances: FakeWebSocket[] = []
class FakeWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  readyState = FakeWebSocket.CONNECTING
  binaryType = 'blob'
  onopen: (() => void) | null = null
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: ((e: Event) => void) | null = null
  onclose: (() => void) | null = null
  constructor(url: string) {
    sockets.push(url)
    instances.push(this)
  }
  send() {}
  close() {
    this.readyState = FakeWebSocket.CLOSED
    this.onclose?.()
  }
}

beforeEach(() => {
  sockets.length = 0
  instances.length = 0
  written.length = 0
  dataHandlers.length = 0
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeWebSocket)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(50)
  })
}


const lastData = () => dataHandlers[dataHandlers.length - 1]

async function connected() {
  render(<Terminal id="t1" sessionId="s1" autoReconnect reconnectDelay={3} />)
  await settle()
  const ws = instances[0]
  await act(async () => {
    ws.readyState = FakeWebSocket.OPEN
    ws.onopen?.()
    ws.onmessage?.({ data: JSON.stringify({ type: 'Connected' }) } as MessageEvent)
  })
  await settle()
  return ws
}

describe('Terminal session end vs drop', () => {
  it('a Close message ends the session without auto-reconnect; Enter reconnects, other keys do not', async () => {
    const ws = await connected()
    await act(async () => {
      ws.onmessage?.({ data: JSON.stringify({ type: 'Close' }) } as MessageEvent)
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })

    expect(screen.queryByText(/Reconnecting in/)).not.toBeInTheDocument()
    expect(screen.queryByText('Connection Lost')).not.toBeInTheDocument()
    expect(written.join('')).toContain('Session ended')
    expect(written.join('')).toContain('press Enter to reconnect')
    expect(sockets).toHaveLength(1)

    await act(async () => { lastData()('x') })
    expect(sockets).toHaveLength(1)
    await act(async () => { lastData()('\r') })
    await settle()
    expect(sockets).toHaveLength(2)
  })

  it('a socket drop without Close still auto-reconnects, and stray keys do not reconnect early', async () => {
    const ws = await connected()
    await act(async () => { ws.readyState = FakeWebSocket.CLOSED; ws.onclose?.() })
    expect(screen.getByText(/Reconnecting in/)).toBeInTheDocument()

    await act(async () => { lastData()('a') })
    expect(sockets).toHaveLength(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(sockets.length).toBeGreaterThan(1)
  })
})
