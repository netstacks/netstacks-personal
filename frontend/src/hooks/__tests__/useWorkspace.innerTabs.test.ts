import { describe, it, expect, vi, beforeEach } from 'vitest'

const confirmDialog = vi.fn()
vi.mock('../../components/ConfirmDialog', () => ({ confirmDialog: (o: unknown) => confirmDialog(o) }))
vi.mock('../../lib/fileOps', () => ({ LocalFileOps: class {}, PendingFileOps: class {} }))
vi.mock('../../lib/gitOps', () => ({ AgentGitOps: class {} }))
vi.mock('../../api/localClient', () => ({ createAgentHttpClient: vi.fn() }))
vi.mock('../../api/remoteAgent', () => ({ deployRemoteAgent: vi.fn(), ensureRemoteCertTrusted: vi.fn() }))
vi.mock('../../components/workspace/WorkspacesPanel', () => ({ updateSavedWorkspace: vi.fn() }))

import { removeInnerTabs, confirmDiscardInnerTabs } from '../useWorkspace'
import type { InnerTab } from '../../types/workspace'

const tab = (id: string, isModified = false): InnerTab =>
  ({ id, type: 'code-editor', title: `${id}.py`, filePath: `/w/${id}.py`, isModified })

describe('removeInnerTabs', () => {
  const tabs = [tab('a'), tab('b'), tab('c')]
  it('keeps the active tab when another is closed', () => {
    expect(removeInnerTabs(tabs, 'a', ['b'])).toEqual({ innerTabs: [tabs[0], tabs[2]], activeInnerTabId: 'a' })
  })
  it('moves active to the neighbour when the active tab closes', () => {
    expect(removeInnerTabs(tabs, 'b', ['b']).activeInnerTabId).toBe('c')
    expect(removeInnerTabs(tabs, 'c', ['c']).activeInnerTabId).toBe('b')
  })
  it('clears active when everything closes', () => {
    expect(removeInnerTabs(tabs, 'b', ['a', 'b', 'c'])).toEqual({ innerTabs: [], activeInnerTabId: null })
  })
})

describe('confirmDiscardInnerTabs', () => {
  beforeEach(() => confirmDialog.mockReset())
  it('does not prompt when nothing is modified', async () => {
    expect(await confirmDiscardInnerTabs([tab('a'), tab('b')])).toBe(true)
    expect(confirmDialog).not.toHaveBeenCalled()
  })
  it('prompts once and honours cancel when a file is modified', async () => {
    confirmDialog.mockResolvedValue(false)
    expect(await confirmDiscardInnerTabs([tab('a', true), tab('b', true)])).toBe(false)
    expect(confirmDialog).toHaveBeenCalledTimes(1)
    expect(confirmDialog.mock.calls[0][0]).toMatchObject({ destructive: true })
  })
  it('resolves true when the user confirms', async () => {
    confirmDialog.mockResolvedValue(true)
    expect(await confirmDiscardInnerTabs([tab('a', true)])).toBe(true)
  })
})
