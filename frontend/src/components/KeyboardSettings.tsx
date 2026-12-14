/**
 * KeyboardSettings - UI for customizing keyboard shortcuts
 */

import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import {
  KEYBOARD_ACTIONS,
  KEYBOARD_CATEGORIES,
  type KeyboardAction,
  type KeybindingConflict,
  type UseKeyboardReturn,
  canonicalBinding,
  eventToBinding,
  formatShortcut,
  isMac,
} from '../hooks/useKeyboard'
import SearchField from './SearchField'
import { confirmDialog } from './ConfirmDialog'
import { useMode } from '../hooks/useMode'
import './KeyboardSettings.css'

import DialogFooter from './DialogFooter'
import Tooltip from './Tooltip'
import SettingsSection from './settings/SettingsSection'
import SettingsItem from './settings/SettingsItem'
interface KeyboardSettingsProps {
  keyboard: UseKeyboardReturn
}

export default function KeyboardSettings({ keyboard }: KeyboardSettingsProps) {
  const { isEnterprise } = useMode()
  const [search, setSearch] = useState('')
  const [editingAction, setEditingAction] = useState<KeyboardAction | null>(null)
  const [pendingBinding, setPendingBinding] = useState<string>('')
  const [conflict, setConflict] = useState<KeybindingConflict | null>(null)
  // A single-action Reset that was refused because its default chord is now taken.
  const [resetBlocked, setResetBlocked] = useState<{ id: KeyboardAction; conflict: KeybindingConflict } | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)

  // Filter actions by search (label, category, or the current chord)
  const filteredActions = useMemo(() => {
    const modeActions = isEnterprise ? KEYBOARD_ACTIONS.filter(a => !a.standaloneOnly) : KEYBOARD_ACTIONS
    if (!search.trim()) return modeActions

    const searchLower = search.toLowerCase()
    return modeActions.filter(
      a =>
        a.label.toLowerCase().includes(searchLower) ||
        a.category.toLowerCase().includes(searchLower) ||
        keyboard.getBinding(a.id).toLowerCase().includes(searchLower) ||
        formatShortcut(keyboard.getBinding(a.id)).toLowerCase().includes(searchLower)
    )
  }, [search, keyboard, isEnterprise])

  // Every category is listed, so no action can be hidden by the grouping.
  const groupedActions = useMemo(() => {
    return KEYBOARD_CATEGORIES
      .map(category => ({ category, actions: filteredActions.filter(a => a.category === category) }))
      .filter(g => g.actions.length > 0)
  }, [filteredActions])

  const stopEditing = useCallback(() => {
    setEditingAction(null)
    setPendingBinding('')
    setConflict(null)
  }, [])

  // Handle clicking edit on an action
  const handleEdit = useCallback((actionId: KeyboardAction) => {
    setResetBlocked(null)
    setEditingAction(actionId)
    setPendingBinding('')
    setConflict(null)
  }, [])

  // Handle key capture while editing
  useEffect(() => {
    if (!editingAction) return

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopImmediatePropagation()

      // Bare Escape cancels and bare Enter saves; combined with a modifier
      // (Ctrl+Enter, Ctrl+Esc, ...) they are recordable chords like any key.
      const bare = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey
      if (bare && e.key === 'Escape') {
        stopEditing()
        return
      }
      if (bare && e.key === 'Enter') {
        // Nothing recorded yet: nothing to save, keep recording.
        if (pendingBindingRef.current) handleSaveRef.current()
        return
      }

      // Convert event to binding string
      const binding = eventToBinding(e)
      if (!binding) return

      setPendingBinding(binding)
      setConflict(keyboard.findConflict(editingAction, binding))
    }

    // Capture on window, which runs before the app's own document-level
    // shortcut listener: while recording, an in-use chord must be recorded
    // (and flagged as a conflict), not executed.
    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true })
  }, [editingAction, keyboard, stopEditing])

  // Latest pending chord / save handler for the (long-lived) key listener.
  const pendingBindingRef = useRef('')
  pendingBindingRef.current = pendingBinding
  const handleSaveRef = useRef<() => void>(() => {})

  // Focus input when editing
  useEffect(() => {
    if (editingAction && inputRef.current) {
      inputRef.current.focus()
    }
  }, [editingAction])

  // Save binding — a conflicting chord is refused: only one of the two
  // actions would ever fire, silently.
  const handleSave = useCallback(() => {
    if (editingAction && pendingBinding && !conflict) {
      keyboard.setBinding(editingAction, pendingBinding)
    }
    stopEditing()
  }, [editingAction, pendingBinding, conflict, keyboard, stopEditing])

  handleSaveRef.current = handleSave

  // Resetting must not hand an action a chord another action now owns —
  // only one of the two would ever fire. Same refusal as the rebind flow.
  const handleReset = useCallback((actionId: KeyboardAction) => {
    const info = KEYBOARD_ACTIONS.find(a => a.id === actionId)
    if (info) {
      const def = isMac() ? info.defaultBinding.mac : info.defaultBinding.windows
      const owner = keyboard.findConflict(actionId, def)
      if (owner) {
        setResetBlocked({ id: actionId, conflict: owner })
        return
      }
    }
    setResetBlocked(null)
    keyboard.resetBinding(actionId)
  }, [keyboard])

  const handleResetAll = useCallback(async () => {
    const ok = await confirmDialog({
      title: 'Reset all keyboard shortcuts?',
      body: 'Every shortcut returns to its default. Your custom shortcuts will be lost.',
      confirmLabel: 'Reset All',
      destructive: true,
    })
    if (!ok) return
    setResetBlocked(null)
    keyboard.resetAllToDefaults()
  }, [keyboard])

  const modifierTip = isMac()
    ? <span>Tip: combine <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>⌥</kbd> <kbd>⌃</kbd> with a key. Changes apply immediately and update the menu bar.</span>
    : <span>Tip: combine Ctrl, Shift, Alt with a key. Changes apply immediately.</span>

  return (
    <>
      <SettingsSection
        title="Keyboard Shortcuts"
        description={modifierTip}
        actions={<button className="ns-btn ns-btn--small" onClick={handleResetAll}>Reset All</button>}
      >
        <SearchField
          placeholder="Search shortcuts..."
          value={search}
          onChange={setSearch}
        />
        {groupedActions.length === 0 && <p className="form-hint">No shortcuts match your search.</p>}
      </SettingsSection>

      {groupedActions.map(({ category, actions }) => (
        <SettingsSection key={category} title={category}>
          <div className="settings-group">
            {actions.map(a => (
              <SettingsItem
                key={a.id}
                title={a.label}
                meta={a.id === 'terminalPaste' && canonicalBinding(keyboard.getBinding(a.id)) === canonicalBinding('Ctrl+V')
                  ? 'Ctrl+V is intercepted for paste, so it never reaches the device (Cisco literal-next, vim visual-block). To send a literal Ctrl+V, rebind Paste to another chord (Ctrl+Shift+V is taken by Paste Passthrough).'
                  : undefined}
                actions={editingAction !== a.id && (
                  <>
                    <kbd className={`keyboard-kbd ${keyboard.isCustomized(a.id) ? 'customized' : ''}`}>
                      {formatShortcut(keyboard.getBinding(a.id))}
                    </kbd>
                    <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => handleEdit(a.id)}>
                      Edit
                    </button>
                    {keyboard.isCustomized(a.id) && (
                      <Tooltip label={`Reset to default (${formatShortcut(isMac() ? a.defaultBinding.mac : a.defaultBinding.windows)})`}><button
                        className="ns-btn ns-btn--small ns-btn--ghost"
                        onClick={() => handleReset(a.id)}
                      >
                        Reset
                      </button></Tooltip>
                    )}
                  </>
                )}
              >
                {resetBlocked?.id === a.id && editingAction !== a.id && (
                  <p className="settings-error">
                    {resetBlocked.conflict.action
                      ? `Can't reset: the default is now used by "${resetBlocked.conflict.label}" — change that shortcut first.`
                      : `Can't reset: the default is reserved for "${resetBlocked.conflict.label}".`}
                  </p>
                )}
                {editingAction === a.id && (
                  <div className="keyboard-edit-mode">
                    <input aria-label="Key binding"
                      ref={inputRef}
                      type="text"
                      className="ns-input keyboard-binding-input"
                      value={pendingBinding ? formatShortcut(pendingBinding) : 'Press keys...'}
                      readOnly
                      onKeyDown={(e) => e.preventDefault()}
                    />
                    {conflict && (
                      <p className="settings-error">
                        {conflict.action
                          ? `Already used by "${conflict.label}" — change that shortcut first.`
                          : `Reserved for "${conflict.label}".`}
                      </p>
                    )}
                    <DialogFooter
                      primary={{ label: 'Save', onClick: handleSave, disabled: !pendingBinding || !!conflict }}
                      onCancel={stopEditing}
                      inline
                      small
                    />
                  </div>
                )}
              </SettingsItem>
            ))}
          </div>
        </SettingsSection>
      ))}
    </>
  )
}
