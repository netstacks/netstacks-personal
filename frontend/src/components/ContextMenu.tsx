import type { FeatureId } from '../features/registry'
import { customActionTypeFeature } from './terminalMenuFeatures'
import { useEffect, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useClampedMenuPosition } from '../hooks/useClampedMenuPosition'
import { popupNativeMenu } from '../lib/nativeMenu'
import { isTauri } from '../lib/nativeWindow'
import { getPlatform } from '../utils/platform'
import './ContextMenu.css'
import type { Detection } from '../types/detection'
import { isIPv4Metadata, isIPv6Metadata } from '../types/detection'
import { lookupOui, lookupDns, lookupWhois, lookupAsn, formatOuiResult, formatDnsResult, formatWhoisResult, formatAsnResult } from '../api/lookup'
import { showToast } from './Toast'
import { formatShortcut, getCurrentBinding } from '../hooks/useKeyboard'

interface MenuItem {
  id: string
  label: string
  /** Decorative; native macOS menus omit icons. */
  icon?: React.ReactNode
  /** Keybinding such as "Cmd+I" or "Del" (formatted for display per platform). */
  shortcut?: string
  divider?: boolean
  disabled?: boolean
  /** Destructive action (red in the HTML menu; native menus have no such style). */
  danger?: boolean
  /** Check state for a toggle/radio item; undefined for a plain item. */
  checked?: boolean
  /** Nested items; `action` is not called for a submenu parent. */
  submenu?: MenuItem[]
  action: () => void
}

interface ContextMenuProps {
  position: { x: number; y: number } | null
  items: MenuItem[]
  onClose: () => void
}

/** macOS under Tauri: a real NSMenu (it can extend past the window); elsewhere the HTML menu. */
function ContextMenu(props: ContextMenuProps): React.ReactElement | null {
  return getPlatform() === 'macos' && isTauri() ? <NativeContextMenu {...props} /> : <HtmlContextMenu {...props} />
}

function NativeContextMenu({ position, items, onClose }: ContextMenuProps): null {
  const itemsRef = useRef(items)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    itemsRef.current = items
    onCloseRef.current = onClose
  })

  useEffect(() => {
    if (!position) return
    void popupNativeMenu(itemsRef.current, position).then(() => onCloseRef.current())
  }, [position])

  return null
}

/** The selectable rows of one menu level (submenu rows sit in a role="none" wrapper). */
function menuItems(menu: HTMLElement | null): HTMLButtonElement[] {
  if (!menu) return []
  return Array.from(menu.children).flatMap((child) => {
    const row = child.getAttribute('role') === 'none' ? child.firstElementChild : child
    return row instanceof HTMLButtonElement && row.getAttribute('role')?.startsWith('menuitem') && !row.disabled ? [row] : []
  })
}

/**
 * Arrow/Home/End movement (wrapping) and first-letter typeahead within one
 * menu level. Returns true when the key was handled.
 */
function moveFocus(menu: HTMLElement | null, key: string): boolean {
  const rows = menuItems(menu)
  if (rows.length === 0) return false
  const current = rows.indexOf(document.activeElement as HTMLButtonElement)
  let next: number | null = null
  if (key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % rows.length
  else if (key === 'ArrowUp') next = current < 0 ? rows.length - 1 : (current - 1 + rows.length) % rows.length
  else if (key === 'Home') next = 0
  else if (key === 'End') next = rows.length - 1
  else if (key.length === 1 && /\S/.test(key)) {
    const letter = key.toLowerCase()
    const order = [...rows.slice(current + 1), ...rows.slice(0, current + 1)]
    const match = order.find((row) => row.textContent?.trim().toLowerCase().startsWith(letter))
    if (!match) return false
    next = rows.indexOf(match)
  }
  if (next === null) return false
  rows[next].focus()
  return true
}

function HtmlContextMenu({ position, items, onClose }: ContextMenuProps): React.ReactElement | null {
  const { ref, style } = useClampedMenuPosition(position)

  // Close on click outside or Escape key
  useEffect(() => {
    if (!position) return

    const handleClickOutside = () => onClose()
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }

    // Delay to avoid immediate close from the right-click event
    const timerId = setTimeout(() => {
      document.addEventListener('click', handleClickOutside)
      document.addEventListener('contextmenu', handleClickOutside)
      document.addEventListener('keydown', handleKeyDown)
    }, 0)

    return () => {
      clearTimeout(timerId)
      document.removeEventListener('click', handleClickOutside)
      document.removeEventListener('contextmenu', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [position, onClose])

  // Keyboard focus moves into the menu on open and back to where it was on
  // close — unless the chosen action moved focus elsewhere (e.g. a dialog).
  useLayoutEffect(() => {
    if (!position) return
    const menu = ref.current
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
    menuItems(menu)[0]?.focus({ preventScroll: true })
    return () => {
      const active = document.activeElement
      const focusLeftWithMenu = !active || active === document.body || (menu?.contains(active) ?? false)
      if (focusLeftWithMenu && returnTo?.isConnected) returnTo.focus({ preventScroll: true })
    }
  }, [position, ref])

  const handleItemClick = useCallback((item: MenuItem) => {
    if (!item.disabled) {
      item.action()
      onClose()
    }
  }, [onClose])

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault()
      onClose()
    } else if (moveFocus(ref.current, e.key)) {
      e.preventDefault()
    }
  }, [onClose, ref])

  if (!position) return null

  return (
    <div
      ref={ref}
      className="context-menu"
      style={style}
      role="menu"
      aria-orientation="vertical"
      onKeyDown={handleKeyDown}
    >
      {items.map((item, index) => {
        if (item.divider) {
          return <div key={`divider-${index}`} className="context-menu-divider" role="separator" />
        }
        if (item.submenu) {
          return <HtmlSubmenu key={item.id} item={item} onItemClick={handleItemClick} />
        }
        return <HtmlMenuItem key={item.id} item={item} onClick={() => handleItemClick(item)} />
      })}
    </div>
  )
}

function itemClassName(item: MenuItem, extra?: string): string {
  return ['context-menu-item', extra, item.danger && 'context-menu-item-danger', item.disabled && 'disabled'].filter(Boolean).join(' ')
}

const CheckIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M20 6L9 17l-5-5" />
  </svg>
)

function HtmlMenuItem({ item, onClick }: { item: MenuItem; onClick: () => void }): React.ReactElement {
  const checkable = item.checked !== undefined
  return (
    <button
      className={itemClassName(item)}
      onClick={onClick}
      disabled={item.disabled}
      role={checkable ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={checkable ? item.checked : undefined}
      tabIndex={-1}
    >
      {checkable
        ? <span className="context-menu-icon">{item.checked && CheckIcon}</span>
        : item.icon && <span className="context-menu-icon">{item.icon}</span>}
      <span className="context-menu-label">{item.label}</span>
      {item.shortcut && <span className="context-menu-shortcut">{formatShortcut(item.shortcut)}</span>}
    </button>
  )
}

/**
 * A submenu row; its flyout opens on hover, click, ArrowRight, Enter or Space
 * and flips at the window edge. From the keyboard, focus moves into the
 * flyout; ArrowLeft or Escape closes it and returns focus to the row.
 */
function HtmlSubmenu({ item, onItemClick }: { item: MenuItem; onItemClick: (item: MenuItem) => void }): React.ReactElement {
  const [open, setOpen] = useState(false)
  const [focusOnOpen, setFocusOnOpen] = useState(false)
  const triggerRef = useRef<HTMLDivElement>(null)
  const rowRef = useRef<HTMLButtonElement>(null)
  const flyoutRef = useRef<HTMLDivElement>(null)
  const [flyoutStyle, setFlyoutStyle] = useState<React.CSSProperties>({ visibility: 'hidden' })

  useLayoutEffect(() => {
    let next: React.CSSProperties = { visibility: 'hidden' }
    if (open && triggerRef.current && flyoutRef.current) {
      const margin = 8
      const trigger = triggerRef.current.getBoundingClientRect()
      const flyout = flyoutRef.current.getBoundingClientRect()
      const left = trigger.right + flyout.width + margin > window.innerWidth
        ? Math.max(margin, trigger.left - flyout.width)
        : trigger.right
      const top = Math.max(margin, Math.min(trigger.top, window.innerHeight - flyout.height - margin))
      next = { left, top }
    }
    // Placement depends on the measured flyout, so it is set after layout.
    setFlyoutStyle(next)
  }, [open])

  useEffect(() => {
    if (open && focusOnOpen) menuItems(flyoutRef.current)[0]?.focus({ preventScroll: true })
  }, [open, focusOnOpen])

  const openFromKeyboard = () => {
    setFocusOnOpen(true)
    setOpen(true)
  }
  const closeToRow = () => {
    setOpen(false)
    setFocusOnOpen(false)
    rowRef.current?.focus({ preventScroll: true })
  }

  return (
    <div
      ref={triggerRef}
      role="none"
      onMouseEnter={() => { setFocusOnOpen(false); setOpen(!item.disabled) }}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        ref={rowRef}
        className={itemClassName(item, 'context-menu-item-submenu')}
        disabled={item.disabled}
        role="menuitem"
        tabIndex={-1}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen(true) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            openFromKeyboard()
          }
        }}
      >
        {item.icon && <span className="context-menu-icon">{item.icon}</span>}
        <span className="context-menu-label">{item.label}</span>
        <span className="context-menu-arrow">▶</span>
      </button>
      {open && (
        <div
          ref={flyoutRef}
          className="context-menu"
          style={flyoutStyle}
          role="menu"
          aria-orientation="vertical"
          aria-label={item.label}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              closeToRow()
            } else if (moveFocus(flyoutRef.current, e.key)) {
              e.preventDefault()
              e.stopPropagation()
            }
          }}
        >
          {item.submenu!.map((child, index) => child.divider
            ? <div key={`divider-${index}`} className="context-menu-divider" role="separator" />
            : <HtmlMenuItem key={child.id} item={child} onClick={() => onItemClick(child)} />)}
        </div>
      )}
    </div>
  )
}

export default ContextMenu

// Export MenuItem type for external use
export type { MenuItem }

// Device context menu items with Edit, Delete, and AI options
export const getDeviceMenuItems = (
  _deviceName: string,
  onEdit: () => void,
  onDelete: () => void,
  onAnalyze: () => void,
  onShowConfig: () => void,
  onTroubleshoot: () => void,
  onFindPath: () => void,
  onFocusTerminal: () => void,
  onOpenAIChat: () => void,
  onConnect?: () => void,
  onAddToDiscovery?: () => void
): MenuItem[] => {
  return [
    {
      id: 'device-edit',
      label: 'Edit Device',
      icon: <EditIcon />,
      action: onEdit
    },
    {
      id: 'device-delete',
      label: 'Delete Device',
      shortcut: 'Del',
      icon: <DeleteIcon />,
      action: onDelete
    },
    {
      id: 'divider-edit',
      label: '',
      divider: true,
      action: () => {}
    },
    ...(onConnect ? [{
      id: 'device-connect',
      label: 'Connect',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <polyline points="4 17 10 11 4 5" />
          <line x1="12" y1="19" x2="20" y2="19" />
        </svg>
      ),
      action: onConnect
    },
    {
      id: 'divider-connect',
      label: '',
      divider: true,
      action: () => {}
    }] as MenuItem[] : []),
    {
      id: 'ai-analyze',
      label: 'AI: Analyze Device',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="11" cy="11" r="8" />
          <path d="M21 21l-4.35-4.35" />
          <path d="M11 8v6M8 11h6" />
        </svg>
      ),
      action: onAnalyze
    },
    {
      id: 'ai-config',
      label: 'AI: Show Config',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M7 8h10M7 12h10M7 16h6" />
        </svg>
      ),
      action: onShowConfig
    },
    {
      id: 'ai-troubleshoot',
      label: 'AI: Troubleshoot',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
        </svg>
      ),
      action: onTroubleshoot
    },
    {
      id: 'ai-find-path',
      label: 'AI: Find Path To...',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="5" cy="12" r="3" />
          <circle cx="19" cy="12" r="3" />
          <path d="M8 12h8" strokeDasharray="2 2" />
        </svg>
      ),
      action: onFindPath
    },
    {
      id: 'divider-1',
      label: '',
      divider: true,
      action: () => {}
    },
    {
      id: 'focus-terminal',
      label: 'Focus Terminal',
      shortcut: 'Enter',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <polyline points="4 17 10 11 4 5" />
          <line x1="12" y1="19" x2="20" y2="19" />
        </svg>
      ),
      action: onFocusTerminal
    },
    {
      id: 'open-ai-chat',
      label: 'Open AI Assistant',
      shortcut: 'Cmd+I',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M12 2L2 7l10 5 10-5-10-5z" />
          <path d="M2 17l10 5 10-5" />
          <path d="M2 12l10 5 10-5" />
        </svg>
      ),
      action: onOpenAIChat
    },
    ...(onAddToDiscovery ? [{
      id: 'add-to-discovery',
      label: 'Add to Discovery',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="12" cy="12" r="3" />
          <path d="M12 1v4M12 19v4M4.22 4.22l2.83 2.83M16.95 16.95l2.83 2.83M1 12h4M19 12h4M4.22 19.78l2.83-2.83M16.95 7.05l2.83-2.83" />
        </svg>
      ),
      action: onAddToDiscovery
    }] as MenuItem[] : []),
  ]
}

// Pre-built AI menu items for device context menu (topology right-click)
export const getDeviceAIMenuItems = (
  _deviceName: string,
  onAnalyze: () => void,
  onShowConfig: () => void,
  onTroubleshoot: () => void,
  onFindPath: () => void,
  onFocusTerminal: () => void,
  onOpenAIChat: () => void,
): MenuItem[] => {
  return [
    {
      id: 'ai-analyze',
      label: 'AI: Analyze Device',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="11" cy="11" r="8" />
          <path d="M21 21l-4.35-4.35" />
          <path d="M11 8v6M8 11h6" />
        </svg>
      ),
      action: onAnalyze
    },
    {
      id: 'ai-config',
      label: 'AI: Show Config',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M7 8h10M7 12h10M7 16h6" />
        </svg>
      ),
      action: onShowConfig
    },
    {
      id: 'ai-troubleshoot',
      label: 'AI: Troubleshoot',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
        </svg>
      ),
      action: onTroubleshoot
    },
    {
      id: 'ai-find-path',
      label: 'AI: Find Path To...',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="5" cy="12" r="3" />
          <circle cx="19" cy="12" r="3" />
          <path d="M8 12h8" strokeDasharray="2 2" />
        </svg>
      ),
      action: onFindPath
    },
    {
      id: 'divider-1',
      label: '',
      divider: true,
      action: () => {}
    },
    {
      id: 'focus-terminal',
      label: 'Focus Terminal',
      shortcut: 'Enter',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <polyline points="4 17 10 11 4 5" />
          <line x1="12" y1="19" x2="20" y2="19" />
        </svg>
      ),
      action: onFocusTerminal
    },
    {
      id: 'open-ai-chat',
      label: 'Open AI Assistant',
      shortcut: 'Cmd+I',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M12 2L2 7l10 5 10-5-10-5z" />
          <path d="M2 17l10 5 10-5" />
          <path d="M2 12l10 5 10-5" />
        </svg>
      ),
      action: onOpenAIChat
    },
  ]
}

// Pre-built AI menu items
const AI_ITEM_IDS = new Set(['ask-ai', 'divider-0', 'ai-explain', 'ai-fix', 'ai-suggest', 'divider-1'])
// Detection items that hand the value to the AI.
const AI_DETECTION_IDS = new Set(['detection-interface-info', 'detection-vlan-info', 'detection-subnet-calc'])

export const getAIMenuItems = (
  selectedText: string,
  onExplain: () => void,
  onFix: () => void,
  onSuggest: () => void,
  onCopy: () => void,
  onPaste: () => void,
  onAskAI: () => void,
  onSessionSettings?: () => void,
  /** False while the AI feature is off: the AI items are left out. */
  ai = true,
): MenuItem[] => {
  const hasSelection = selectedText.trim().length > 0

  let items: MenuItem[] = [
    {
      id: 'ask-ai',
      label: 'Ask AI',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M12 2L2 7l10 5 10-5-10-5z" />
          <path d="M2 17l10 5 10-5" />
          <path d="M2 12l10 5 10-5" />
        </svg>
      ),
      action: onAskAI
    },
    {
      id: 'divider-0',
      label: '',
      divider: true,
      action: () => {}
    },
    {
      id: 'ai-explain',
      label: 'AI: Explain',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      ),
      disabled: !hasSelection,
      action: onExplain
    },
    {
      id: 'ai-fix',
      label: 'AI: Fix/Debug',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
        </svg>
      ),
      disabled: !hasSelection,
      action: onFix
    },
    {
      id: 'ai-suggest',
      label: 'AI: Suggest',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
        </svg>
      ),
      disabled: !hasSelection,
      action: onSuggest
    },
    {
      id: 'divider-1',
      label: '',
      divider: true,
      action: () => {}
    },
    {
      id: 'copy',
      label: 'Copy',
      shortcut: getCurrentBinding('terminalCopy'),
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
      ),
      disabled: !hasSelection,
      action: onCopy
    },
    {
      id: 'paste',
      label: 'Paste',
      shortcut: getCurrentBinding('terminalPaste'),
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
          <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
        </svg>
      ),
      action: onPaste
    },
  ]

  // Add session settings if callback provided (for saved sessions)
  if (!ai) items = items.filter(i => !AI_ITEM_IDS.has(i.id))

  if (onSessionSettings) {
    items.push(
      {
        id: 'divider-3',
        label: '',
        divider: true,
        action: () => {}
      },
      {
        id: 'session-settings',
        label: 'Session Settings',
        icon: (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z" />
          </svg>
        ),
        action: onSessionSettings
      }
    )
  }

  return items
}

// Bolt icon for custom commands
const LinkIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </svg>
)

const BoltIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path d="M13 2L3 14h9l-1 10 10-12h-9l1-10z" />
  </svg>
)

/**
 * Generate context menu items for user-defined custom commands.
 *
 * Static commands (detection_types = null) appear when there is no detection.
 * Dynamic commands appear when the detection type matches.
 */
export const getCustomCommandMenuItems = (
  commands: { id: string; name: string; command: string; detection_types: string | null; enabled: boolean; action_type?: string; quick_action_id?: string | null; quick_action_variable?: string | null; script_id?: string | null }[],
  detection: Detection | null,
  onRunCommand: (cmd: string) => void,
  onRunQuickAction?: (quickActionId: string, variableName: string, value: string) => void,
  onRunScript?: (scriptId: string, detectedValue: string | null) => void,
  /** "Open URL" actions: the URL template and the detected value (or ''). */
  onOpenUrl?: (urlTemplate: string, value: string) => void,
  /** Feature switches: an action whose type needs an off feature is omitted. */
  on: (id: FeatureId) => boolean = () => true,
): MenuItem[] => {
  const items: MenuItem[] = []
  const applicableCommands = commands.filter(cmd => {
    if (!cmd.enabled) return false
    const needs = customActionTypeFeature(cmd.action_type)
    if (needs && !on(needs)) return false
    // An Open URL action is never typed into the terminal.
    if (cmd.action_type === 'url' && !onOpenUrl) return false
    if (!cmd.detection_types) {
      // Static command: always show regardless of context
      return true
    }
    if (!detection) return false
    // Dynamic command: show when detection type matches
    try {
      const types: string[] = JSON.parse(cmd.detection_types)
      // For custom regex types, match if the detection metadata has the same pattern
      return types.some(t => {
        if (t.startsWith('regex:') && detection.metadata.type === 'regex') {
          return t.slice(6) === (detection.metadata as { pattern: string }).pattern
        }
        return t === detection.type
      })
    } catch {
      return false
    }
  })

  if (applicableCommands.length === 0) return []

  items.push({ id: 'custom-cmd-divider', label: '', divider: true, action: () => {} })

  for (const cmd of applicableCommands) {
    if (cmd.action_type === 'script' && cmd.script_id) {
      items.push({
        id: `custom-cmd-${cmd.id}`,
        label: cmd.name,
        icon: <ScriptIcon />,
        action: () => onRunScript?.(cmd.script_id!, detection?.value ?? null),
      })
    } else if (cmd.action_type === 'url') {
      items.push({
        id: `custom-cmd-${cmd.id}`,
        label: cmd.name,
        icon: <LinkIcon />,
        action: () => onOpenUrl!(cmd.command, detection?.value ?? ''),
      })
    } else if (cmd.action_type === 'quick_action' && cmd.quick_action_id && cmd.quick_action_variable) {
      items.push({
        id: `custom-cmd-${cmd.id}`,
        label: cmd.name,
        icon: <QuickActionIcon />,
        action: () => onRunQuickAction?.(cmd.quick_action_id!, cmd.quick_action_variable!, detection?.value ?? ''),
      })
    } else {
      const resolvedCommand = detection
        ? cmd.command.replace(/\{value\}/g, detection.value)
        : cmd.command
      items.push({
        id: `custom-cmd-${cmd.id}`,
        label: cmd.name,
        icon: <BoltIcon />,
        action: () => onRunCommand(resolvedCommand),
      })
    }
  }
  return items
}

// Code icon for script custom commands
const ScriptIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <polyline points="16 18 22 12 16 6" />
    <polyline points="8 6 2 12 8 18" />
  </svg>
)

// Zap icon for quick action custom commands
const QuickActionIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
)

// SVG icon components for detection menu items
const PingIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
  </svg>
)

const TracerouteIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <circle cx="5" cy="12" r="2" />
    <circle cx="12" cy="12" r="2" />
    <circle cx="19" cy="12" r="2" />
    <path d="M7 12h3M14 12h3" strokeDasharray="2 2" />
  </svg>
)

const DnsIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M3 9h18M9 21V9" />
  </svg>
)

const WhoisIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <circle cx="11" cy="11" r="8" />
    <path d="M21 21l-4.35-4.35" />
    <path d="M11 8v6M8 11h6" />
  </svg>
)

const CopyIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
)

// AIIcon available if needed for future AI menu items

const InterfaceIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <rect x="2" y="6" width="20" height="12" rx="2" />
    <path d="M6 10h.01M10 10h.01M14 10h.01" />
  </svg>
)

const VlanIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path d="M4 4h16v4H4zM4 10h16v4H4zM4 16h16v4H4z" />
  </svg>
)

const SubnetIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <circle cx="12" cy="12" r="10" />
    <path d="M2 12h20M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z" />
  </svg>
)

const AsnIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path d="M12 2L2 7l10 5 10-5-10-5z" />
    <path d="M2 17l10 5 10-5" />
    <path d="M2 12l10 5 10-5" />
  </svg>
)

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <circle cx="11" cy="11" r="8" />
    <path d="M21 21l-4.35-4.35" />
  </svg>
)

const SnmpStatsIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <rect x="3" y="14" width="4" height="7" rx="1" />
    <rect x="10" y="9" width="4" height="12" rx="1" />
    <rect x="17" y="4" width="4" height="17" rx="1" />
    <path d="M3 3l4 4M10 3l2 3M17 1l2 2" strokeDasharray="1.5 1.5" />
  </svg>
)

// SVG icons for annotation context menu
const EditIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" />
    <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" />
  </svg>
)

const DeleteIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
    <line x1="10" y1="11" x2="10" y2="17" />
    <line x1="14" y1="11" x2="14" y2="17" />
  </svg>
)

const BringToFrontIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <rect x="8" y="8" width="12" height="12" rx="1" />
    <path d="M4 16V6a2 2 0 012-2h10" />
  </svg>
)

const SendToBackIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <rect x="4" y="4" width="12" height="12" rx="1" />
    <path d="M20 8v10a2 2 0 01-2 2H8" />
  </svg>
)

const BringForwardIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path d="M12 19V5M5 12l7-7 7 7" />
  </svg>
)

const SendBackwardIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path d="M12 5v14M5 12l7 7 7-7" />
  </svg>
)

/**
 * Generate context menu items for an annotation (text, shape, line)
 */
export const getAnnotationMenuItems = (
  annotationType: 'text' | 'shape' | 'line' | 'group',
  onEdit: () => void,
  onDelete: () => void,
  onBringToFront: () => void,
  onBringForward: () => void,
  onSendBackward: () => void,
  onSendToBack: () => void
): MenuItem[] => {
  const items: MenuItem[] = []

  // Edit option (only for text annotations)
  if (annotationType === 'text') {
    items.push({
      id: 'annotation-edit',
      label: 'Edit Text',
      icon: <EditIcon />,
      action: onEdit
    })
  }

  // Delete
  items.push({
    id: 'annotation-delete',
    label: 'Delete',
    shortcut: 'Del',
    icon: <DeleteIcon />,
    action: onDelete
  })

  // Divider
  items.push({
    id: 'annotation-divider-1',
    label: '',
    divider: true,
    action: () => {}
  })

  // Layer ordering
  items.push(
    {
      id: 'annotation-bring-to-front',
      label: 'Bring to Front',
      icon: <BringToFrontIcon />,
      action: onBringToFront
    },
    {
      id: 'annotation-bring-forward',
      label: 'Bring Forward',
      icon: <BringForwardIcon />,
      action: onBringForward
    },
    {
      id: 'annotation-send-backward',
      label: 'Send Backward',
      icon: <SendBackwardIcon />,
      action: onSendBackward
    },
    {
      id: 'annotation-send-to-back',
      label: 'Send to Back',
      icon: <SendToBackIcon />,
      action: onSendToBack
    }
  )

  return items
}

/**
 * Generate context menu items for a detected network identifier
 *
 * Actions are split into two categories:
 * 1. Terminal commands (ping, traceroute) - sent directly to terminal
 * 2. Lookups (OUI, DNS, WHOIS, ASN) - direct API calls with toast results
 */
export const getDetectionMenuItems = (
  detection: Detection,
  onRunCommand: (cmd: string) => void,
  onCopy: (text: string) => void,
  onAIAction: (action: string, context: string) => void,
  onSnmpQuickLook?: (interfaceName: string) => void,
  /** False while the AI feature is off: items that ask the AI are left out. */
  ai = true,
): MenuItem[] => {
  const { type, value, normalizedValue, metadata } = detection
  const items: MenuItem[] = []

  // Build label with metadata badges
  const getBadge = (): string | null => {
    if (isIPv4Metadata(metadata)) {
      if (metadata.isPrivate) return ' (Private)'
      if (metadata.isMulticast) return ' (Multicast)'
      if (metadata.isLoopback) return ' (Loopback)'
    }
    if (isIPv6Metadata(metadata)) {
      if (metadata.isLinkLocal) return ' (Link-Local)'
      if (metadata.isLoopback) return ' (Loopback)'
    }
    return null
  }

  const badge = getBadge()
  const displayValue = value.length > 30 ? value.slice(0, 27) + '...' : value

  // Helper for async lookup actions - only show result (success/error), not loading state
  const doOuiLookup = async (mac: string) => {
    const result = await lookupOui(mac)
    const message = formatOuiResult(result)
    showToast(`${mac}: ${message}`, result.error ? 'error' : 'success', 8000)
  }

  const doDnsLookup = async (query: string) => {
    const result = await lookupDns(query)
    const message = formatDnsResult(result)
    showToast(`${query} → ${message}`, result.error ? 'error' : 'success', 8000)
  }

  const doWhoisLookup = async (query: string) => {
    const result = await lookupWhois(query)
    const message = formatWhoisResult(result)
    showToast(message, result.error ? 'error' : 'success', 10000)
  }

  const doAsnLookup = async (asn: string) => {
    const result = await lookupAsn(asn)
    const message = formatAsnResult(result)
    showToast(message, result.error ? 'error' : 'success', 10000)
  }

  switch (type) {
    case 'ipv4':
    case 'ipv6':
      items.push(
        {
          id: 'detection-ping',
          label: `Ping ${displayValue}${badge || ''}`,
          icon: <PingIcon />,
          action: () => onRunCommand(`ping ${value}`)
        },
        {
          id: 'detection-traceroute',
          label: `Traceroute`,
          icon: <TracerouteIcon />,
          action: () => onRunCommand(`traceroute ${value}`)
        },
        {
          id: 'detection-mtr',
          label: `MTR`,
          icon: <TracerouteIcon />,
          action: () => onRunCommand(`mtr ${value}`)
        },
        {
          id: 'detection-dns',
          label: 'DNS Reverse Lookup',
          icon: <DnsIcon />,
          action: () => doDnsLookup(value)
        },
        {
          id: 'detection-whois',
          label: 'Whois Lookup',
          icon: <WhoisIcon />,
          action: () => doWhoisLookup(value)
        }
      )
      break

    case 'mac':
      items.push(
        {
          id: 'detection-oui',
          label: `OUI Lookup: ${displayValue}`,
          icon: <SearchIcon />,
          action: () => doOuiLookup(value)
        }
      )
      break

    case 'hostname':
      items.push(
        {
          id: 'detection-dns-lookup',
          label: `DNS Lookup: ${displayValue}`,
          icon: <DnsIcon />,
          action: () => doDnsLookup(value)
        },
        {
          id: 'detection-ping',
          label: 'Ping',
          icon: <PingIcon />,
          action: () => onRunCommand(`ping ${value}`)
        },
        {
          id: 'detection-traceroute',
          label: 'Traceroute',
          icon: <TracerouteIcon />,
          action: () => onRunCommand(`traceroute ${value}`)
        },
        {
          id: 'detection-mtr',
          label: 'MTR',
          icon: <TracerouteIcon />,
          action: () => onRunCommand(`mtr ${value}`)
        },
        {
          id: 'detection-whois',
          label: 'Whois Lookup',
          icon: <WhoisIcon />,
          action: () => doWhoisLookup(value)
        }
      )
      break

    case 'interface':
      if (onSnmpQuickLook) {
        items.push({
          id: 'detection-snmp-quicklook',
          label: `SNMP Stats: ${displayValue}`,
          icon: <SnmpStatsIcon />,
          action: () => onSnmpQuickLook(value)
        })
      }
      items.push(
        {
          id: 'detection-interface-info',
          label: `Show Interface: ${displayValue}`,
          icon: <InterfaceIcon />,
          action: () => onAIAction('interface-info', `Show information about network interface: ${value}`)
        }
      )
      break

    case 'vlan':
      items.push(
        {
          id: 'detection-vlan-info',
          label: `Show VLAN Info: ${displayValue}`,
          icon: <VlanIcon />,
          action: () => onAIAction('vlan-info', `Show information about VLAN: ${value}`)
        }
      )
      break

    case 'cidr':
      items.push(
        {
          id: 'detection-subnet-calc',
          label: `Calculate Subnet: ${displayValue}`,
          icon: <SubnetIcon />,
          action: () => onAIAction('subnet-calc', `Calculate subnet details for CIDR notation: ${value}`)
        },
        {
          id: 'detection-whois',
          label: 'Whois Lookup',
          icon: <WhoisIcon />,
          action: () => {
            // Extract network address from CIDR for whois
            const network = value.split('/')[0]
            doWhoisLookup(network)
          }
        },
        {
          id: 'detection-ping-network',
          label: 'Ping Network',
          icon: <PingIcon />,
          action: () => {
            // Extract network address from CIDR
            const network = value.split('/')[0]
            onRunCommand(`ping ${network}`)
          }
        }
      )
      break

    case 'asn':
      items.push(
        {
          id: 'detection-asn-lookup',
          label: `ASN Lookup: ${displayValue}`,
          icon: <AsnIcon />,
          action: () => doAsnLookup(value)
        }
      )
      break
  }

  if (!ai) {
    for (let i = items.length - 1; i >= 0; i--) if (AI_DETECTION_IDS.has(items[i].id)) items.splice(i, 1)
  }

  // Add divider before copy action (none when nothing precedes it)
  if (items.length > 0) items.push(
    {
      id: 'detection-divider',
      label: '',
      divider: true,
      action: () => {}
    },
  )
  items.push(
    {
      id: 'detection-copy',
      label: `Copy: ${normalizedValue}`,
      icon: <CopyIcon />,
      action: () => onCopy(normalizedValue)
    }
  )

  return items
}
