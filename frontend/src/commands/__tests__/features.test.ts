import { beforeEach, describe, expect, it, vi } from 'vitest'

const tauri = vi.hoisted(() => ({ invoke: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: tauri.invoke }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}) }))

import { act, render } from '@testing-library/react'
import { createElement } from 'react'
import { dispatchCommand, useCommandStore, visibleCommands } from '../registry'
import { commandFeatures, commandVisible, guardShortcut, hiddenMenuIds, shortcutAllowed, visibleMenuEntries } from '../commandFeatures'
import { getActiveContext } from '../activeContext'
import { MenuBridge } from '../menuBridge'
import { MENU_MODEL } from '../menuModel'
import { setFeaturesForTests } from '../../features/store'

const ids = () => visibleCommands().map(c => c.id)

function register(id: string, run = vi.fn()) {
  useCommandStore.getState().register({ id, label: id, category: 'tools', run })
  return run
}

describe('commands follow the feature switches', () => {
  beforeEach(() => {
    for (const id of Array.from(useCommandStore.getState().commands.keys())) useCommandStore.getState().unregister(id)
    tauri.invoke.mockClear()
  })

  it('a command of an off feature is not visible and does not run', async () => {
    setFeaturesForTests('none')
    const run = register('tools.snippets')
    expect(ids()).not.toContain('tools.snippets')
    await dispatchCommand('tools.snippets', getActiveContext())
    expect(run).not.toHaveBeenCalled()
  })

  it('it appears and runs once the feature is on', async () => {
    setFeaturesForTests({ snippets: true })
    const run = register('tools.snippets')
    expect(ids()).toContain('tools.snippets')
    await dispatchCommand('tools.snippets', getActiveContext())
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('commands without a feature are unaffected', async () => {
    setFeaturesForTests('none')
    const run = register('file.new-session')
    expect(ids()).toContain('file.new-session')
    await dispatchCommand('file.new-session', getActiveContext())
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('every optional command names its feature', () => {
    const expected: Record<string, string[]> = {
      'ai.settings': ['ai'], 'ai.mcp-servers': ['ai'], 'ai.memory': ['ai'], 'ai.toggle-chat': ['ai'],
      'view.toggle-ai-panel': ['ai'],
      'mop.save': ['mops'], 'mop.start': ['mops'], 'file.new-mop': ['mops'], 'navigation.view-changes': ['mops'],
      'navigation.view-topology': ['topology'], 'topology.discover': ['topology'],
      'navigation.view-docs': ['docs'], 'file.new-document': ['docs'], 'document.export': ['docs'],
      'navigation.view-agents': ['ai'],
      'navigation.view-workspaces': ['workspaces', 'apis', 'scripts'],
      'tools.nso': ['nso'], 'tools.quick-actions': ['apis'], 'tools.api-new-request': ['apis'],
      'tools.snippets': ['snippets'], 'tools.scratchpad': ['scratchpad'], 'tools.layouts': ['layouts'],
      'tools.recordings': ['recording'], 'tools.session-logs': ['recording'], 'session.start-troubleshooting': ['recording'],
      'sftp.upload': ['sftp'],
      'edit.clipboard-history': ['clipboard_history'], 'edit.clipboard-import': ['clipboard_history'],
      'workspace.deployRemoteAgent': ['remote_agents'], 'workspace.openRemoteWindow': ['remote_agents'],
      'workspace.git.commit': ['workspaces'],
      // The palette's older entries.
      'view-topology': ['topology'], 'view-docs': ['docs'], 'ai-chat': ['ai'], 'ai-overlay': ['ai'],
      'ai-generate-script': ['ai'], 'new-script': ['scripts'], 'start-troubleshooting': ['recording'],
      'end-troubleshooting': ['recording'],
      // Core.
      'file.new-session': [], 'tools.vault': [], 'tools.mapped-keys': [], 'tools.host-keys': [], 'app.settings': [],
      'view.command-palette': [], 'session.reconnect': [], 'help.about': [],
    }
    for (const [id, features] of Object.entries(expected)) expect(commandFeatures(id), id).toEqual(features)
  })

  it('a command serving several features shows while any of them is on', () => {
    setFeaturesForTests({ scripts: true })
    expect(commandVisible('navigation.view-workspaces')).toBe(true)
    setFeaturesForTests('none')
    expect(commandVisible('navigation.view-workspaces')).toBe(false)
  })

  it('in-app menus drop the entries of off features and never leave stray separators', () => {
    setFeaturesForTests('none')
    for (const section of MENU_MODEL) {
      const entries = visibleMenuEntries(section.entries)
      const commandIds = entries.flatMap(e => e.kind === 'command' ? [e.commandId] : [])
      for (const id of commandIds) expect(commandFeatures(id), id).toEqual([])
      expect(entries[0]?.kind, section.title).not.toBe('separator')
      expect(entries.at(-1)?.kind, section.title).not.toBe('separator')
      entries.forEach((e, i) => { if (i > 0 && e.kind === 'separator') expect(entries[i - 1].kind, section.title).not.toBe('separator') })
    }
    const mop = MENU_MODEL.find(s => s.title === 'MOP')!
    expect(visibleMenuEntries(mop.entries)).toEqual([])
    setFeaturesForTests('all')
    for (const section of MENU_MODEL) expect(visibleMenuEntries(section.entries)).toEqual(section.entries)
  })

  it('lists the native menu items to hide', () => {
    setFeaturesForTests('none')
    expect(hiddenMenuIds()).toEqual(expect.arrayContaining([
      'new-document', 'toggle-ai-panel', 'start-troubleshooting', 'open-remote-window', 'open-quick-actions',
      'open-snippets', 'open-recordings', 'open-layouts', 'open-session-logs', 'open-scratchpad',
      'new-mop', 'save-mop', 'mop-start', 'mop-run-next', 'mop-abort', 'mop-complete',
      'open-ai-settings', 'open-mcp-servers', 'open-ai-memory', 'toggle-ai-chat',
    ]))
    for (const core of ['new-session', 'settings', 'open-vault', 'open-mapped-keys', 'open-host-keys', 'reconnect']) {
      expect(hiddenMenuIds()).not.toContain(core)
    }
    setFeaturesForTests('all')
    expect(hiddenMenuIds()).toEqual([])
  })

  it('menuBridge sends the hidden ids to the shell at startup and when a switch changes', () => {
    setFeaturesForTests('all')
    render(createElement(MenuBridge))
    const sent = () => tauri.invoke.mock.calls.filter(c => c[0] === 'set_menu_hidden_commands').map(c => (c[1] as { ids: string[] }).ids)
    expect(sent()).toEqual([[]])
    act(() => setFeaturesForTests({ ai: true }))
    const last = sent().at(-1)!
    expect(last).toContain('open-snippets')
    expect(last).not.toContain('open-ai-settings')
  })

  it('shortcuts handled outside the registry do nothing while their feature is off', () => {
    const owned = {
      aiChat: 'ai', toggleAiChatPanel: 'ai', aiOverlay: 'ai', aiGenerateScript: 'ai', runScript: 'scripts',
      quickLookNotes: 'docs', quickLookTemplates: 'docs', quickLookOutputs: 'docs', newDocument: 'docs',
      startTroubleshooting: 'recording', scratchpadOpen: 'scratchpad', clipboardHistory: 'clipboard_history',
    } as const
    setFeaturesForTests('none')
    for (const action of Object.keys(owned)) expect(shortcutAllowed(action), action).toBe(false)
    for (const core of ['commandPalette', 'newSession', 'closeTab', 'find']) expect(shortcutAllowed(core), core).toBe(true)
    for (const [action, feature] of Object.entries(owned)) {
      setFeaturesForTests({ [feature]: true })
      expect(shortcutAllowed(action), action).toBe(true)
    }
  })

  it('a guarded shortcut passes on what its handler returns, so a declined key still reaches the focused element', () => {
    setFeaturesForTests('all')
    // false = "not handled": the keyboard hook lets the key through.
    expect(guardShortcut('saveDocument', () => false)()).toBe(false)
    expect(guardShortcut('saveDocument', () => undefined)()).toBeUndefined()
    expect(guardShortcut('runScript', () => true)()).toBe(true)
    // Feature off: the handler does not run and the key is not swallowed.
    setFeaturesForTests('none')
    const handler = vi.fn(() => true)
    expect(guardShortcut('runScript', handler)()).toBe(false)
    expect(handler).not.toHaveBeenCalled()
  })
})
