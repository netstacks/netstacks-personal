import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import type { Clip } from '../../../types/clip'

const confirm = vi.hoisted(() => vi.fn())
vi.mock('../../ConfirmDialog', () => ({ confirmDialog: confirm }))
vi.mock('../../../api/clips', () => ({ listClips: vi.fn(), createClip: vi.fn(), updateClip: vi.fn(), deleteClip: vi.fn(), clearClips: vi.fn() }))
vi.mock('../../../api/client', async (orig) => ({ ...(await orig<object>()), getCurrentMode: () => 'standalone' }))

import * as api from '../../../api/clips'
import ClipHistoryPalette from '../ClipHistoryPalette'
import { useClipStore } from '../../../stores/clipStore'

const mk = (id: string, text: string): Clip => ({
  id, text, createdAt: new Date().toISOString(), provenance: { source: 'app-copy' },
  pinned: false, lineEnding: 'lf', bytes: text.length, lines: 1, redacted: false,
})

function open() {
  render(<ClipHistoryPalette onClose={vi.fn()} canPaste={false} onPaste={vi.fn()} onPreview={vi.fn()} />)
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  api.listClips.mockRejectedValue(new Error('agent down'))
  useClipStore.setState({ clips: [mk('1', 'alpha'), mk('2', 'beta')], loaded: true, loadError: null })
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('ClipHistoryPalette', () => {
  it('Del removes the keyboard-selected row, not the hovered one', () => {
    open()
    const input = screen.getByPlaceholderText(/Search clipboard history/)
    fireEvent.mouseEnter(screen.getByText('beta').closest('.clip-history-row')!)
    fireEvent.keyDown(input, { key: 'Delete' })
    expect(useClipStore.getState().clips).toHaveLength(2)
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    fireEvent.keyDown(input, { key: 'Delete' })
    expect(useClipStore.getState().clips.map((c) => c.id)).toEqual(['2'])
  })

  it('does not clear unpinned clips unless confirmed', async () => {
    confirm.mockResolvedValueOnce(false)
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Clear unpinned' }))
    await Promise.resolve()
    expect(confirm).toHaveBeenCalled()
    expect(useClipStore.getState().clips).toHaveLength(2)
  })

  it('shows an error with Retry instead of "No clips yet" when the load failed', () => {
    useClipStore.setState({ clips: [], loaded: false, loadError: 'agent down' })
    open()
    expect(screen.queryByText(/No clips yet/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  })
})
