import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import type { SnapshotDiff } from '../../../api/mop'

vi.mock('@monaco-editor/react', () => ({
  DiffEditor: ({ original, modified }: { original: string; modified: string }) => (
    <div data-testid="diff" data-original={original} data-modified={modified} />
  ),
  default: () => null,
}))

import MopConfigDiff from '../MopConfigDiff'

afterEach(cleanup)
const base: SnapshotDiff = {
  pre_snapshot_id: 'a', post_snapshot_id: 'b', lines_added: ['vlan 10'], lines_removed: ['vlan 5'],
  has_changes: true, device_id: 'd1', changes: [],
}

describe('MopConfigDiff', () => {
  it('uses the diff editor when before/after text is known', () => {
    render(<MopConfigDiff diff={{ ...base, pre_text: 'vlan 5', post_text: 'vlan 10' }} />)
    const d = screen.getByTestId('diff')
    expect(d).toHaveAttribute('data-original', 'vlan 5')
    expect(d).toHaveAttribute('data-modified', 'vlan 10')
  })
  it('keeps the added/removed lines otherwise', () => {
    render(<MopConfigDiff diff={base} />)
    expect(screen.queryByTestId('diff')).toBeNull()
    expect(screen.getByText('- vlan 5')).toBeInTheDocument()
    expect(screen.getByText('+ vlan 10')).toBeInTheDocument()
  })
})
