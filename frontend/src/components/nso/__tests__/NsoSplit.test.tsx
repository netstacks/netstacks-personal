import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import NsoSplit from '../NsoSplit'

beforeEach(() => localStorage.clear())
afterEach(() => cleanup())

const split = () => screen.getByTestId('nso-split')

describe('NsoSplit', () => {
  it('renders both panes with a keyboard-resizable divider that remembers its width', () => {
    render(<NsoSplit id="t"><div>left</div><div>right</div></NsoSplit>)
    const handle = screen.getByRole('separator', { name: 'Resize panes' })
    const before = Number(handle.getAttribute('aria-valuenow'))
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    const after = Number(handle.getAttribute('aria-valuenow'))
    expect(after).toBeGreaterThan(before)
    expect(split().style.gridTemplateColumns).toContain(`${after}px`)
    cleanup()
    render(<NsoSplit id="t"><div>left</div><div>right</div></NsoSplit>)
    expect(Number(screen.getByRole('separator').getAttribute('aria-valuenow'))).toBe(after)
  })

  it('shows a decorative grip on the divider so it reads as draggable', () => {
    render(<NsoSplit id="g"><div>left</div><div>right</div></NsoSplit>)
    const grip = screen.getByRole('separator', { name: 'Resize panes' }).querySelector('.nso-split-grip')
    expect(grip).not.toBeNull()
    expect(grip?.getAttribute('aria-hidden')).toBe('true')
  })

  it('drags the divider with the pointer', () => {
    render(<NsoSplit id="d" defaultWidth={300}><div>left</div><div>right</div></NsoSplit>)
    const handle = screen.getByRole('separator')
    fireEvent.pointerDown(handle, { clientX: 300, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 380, pointerId: 1 })
    fireEvent.pointerUp(window, { pointerId: 1 })
    expect(Number(handle.getAttribute('aria-valuenow'))).toBe(380)
  })

  it('shows only the second pane when single', () => {
    render(<NsoSplit id="s" single><div>left</div><div>right</div></NsoSplit>)
    expect(screen.queryByText('left')).not.toBeInTheDocument()
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
    expect(screen.getByText('right')).toBeInTheDocument()
  })

  it('keeps the second pane at its minimum when the container is narrower than the stored width', () => {
    let cb: ResizeObserverCallback = () => {}
    vi.stubGlobal('ResizeObserver', class { constructor(c: ResizeObserverCallback) { cb = c } observe() {} disconnect() {} })
    localStorage.setItem('nso.split.n', '900')
    render(<NsoSplit id="n" minWidth={240} minSecond={420}><div>left</div><div>right</div></NsoSplit>)
    act(() => cb([{ contentRect: { width: 1000 } } as ResizeObserverEntry], {} as ResizeObserver))
    expect(Number(screen.getByRole('separator').getAttribute('aria-valuenow'))).toBe(574)
    act(() => cb([{ contentRect: { width: 600 } } as ResizeObserverEntry], {} as ResizeObserver))
    expect(Number(screen.getByRole('separator').getAttribute('aria-valuenow'))).toBe(240)
    vi.unstubAllGlobals()
  })
})
