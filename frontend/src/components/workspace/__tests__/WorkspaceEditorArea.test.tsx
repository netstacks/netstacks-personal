import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../WorkspaceCodeEditor', () => ({
  default: ({ filePath, isActive }: { filePath: string; isActive: boolean }) => (
    <div data-testid={`editor-${filePath}`} data-active={String(isActive)} />
  ),
}))
vi.mock('../WorkspaceBrowser', () => ({ default: () => null }))
vi.mock('../WorkspaceDiffViewer', () => ({ default: () => null }))
vi.mock('../WorkspaceBlameViewer', () => ({ default: () => null }))
vi.mock('../WorkspaceImageViewer', () => ({ default: () => null }))
vi.mock('../WorkspaceMarkdownPreview', () => ({ default: () => null }))

import WorkspaceEditorArea from '../WorkspaceEditorArea'
import type { InnerTab } from '../../../types/workspace'

const tabs: InnerTab[] = [
  { id: 'a', type: 'code-editor', title: 'a.py', filePath: '/w/a.py', isModified: true },
  { id: 'b', type: 'code-editor', title: 'b.py', filePath: '/w/b.py', isModified: false },
]

function setup(activeId: string, extra: Partial<React.ComponentProps<typeof WorkspaceEditorArea>> = {}) {
  const props = {
    innerTabs: tabs, activeInnerTabId: activeId, workspaceRoot: '/w',
    fileOps: {} as never, gitOps: null,
    onSetActiveTab: vi.fn(), onCloseTab: vi.fn(), onMarkModified: vi.fn(), onRunFile: vi.fn(),
    isActive: true, ...extra,
  }
  return { props, ...render(<WorkspaceEditorArea {...props} />) }
}

describe('WorkspaceEditorArea', () => {
  it('keeps inactive code editors mounted so unsaved edits survive tab switches (NS-APP-27)', () => {
    setup('b')
    expect(screen.getByTestId('editor-/w/a.py').getAttribute('data-active')).toBe('false')
    expect(screen.getByTestId('editor-/w/b.py').getAttribute('data-active')).toBe('true')
  })

  it('file tabs are keyboard operable (NS-UI-21)', () => {
    const { props } = setup('a')
    const tab = screen.getAllByRole('tab')[1]
    fireEvent.keyDown(tab, { key: 'Enter' })
    expect(props.onSetActiveTab).toHaveBeenCalledWith('b')
  })
})
