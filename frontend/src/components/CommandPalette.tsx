import { commandVisible } from '../commands/commandFeatures'
import { useFeatureStore } from '../features/store'
import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import {
  dispatchCommand,
  getActiveContext,
  useActiveContextStore,
  useCommandStore,
  type Command as RegistryCommand,
  type CommandCategory,
} from '../commands'
import './CommandPalette.css'
import { isMac, displayShortcut, useKeybindings } from '../hooks/useKeyboard'
import { currentAcceleratorForCommand } from '../commands/keybindingLinks'
import { searchEntities, type SearchHit } from '../api/search'

/**
 * Legacy prop shape for ad-hoc commands. The palette now also reads
 * the global CommandRegistry — adding new commands should go through
 * useCommand(), not this prop. Kept for backward compatibility with
 * a handful of view-switch entries in App.tsx that haven't migrated.
 */
export interface Command {
  id: string
  label: string
  category?: string
  shortcut?: string
  action: () => void
}

interface CommandPaletteProps {
  isOpen: boolean
  onClose: () => void
  commands: Command[]
  onNavigate?: (hit: SearchHit) => void
}

/** Internal row shape unifying legacy and registry-sourced commands. */
interface Row {
  id: string
  label: string
  category: string
  shortcut: string | undefined
  description: string | undefined
  enabled: boolean
  run: () => void
}

/** Display labels for registry categories whose id isn't a plain word. */
const CATEGORY_LABELS: Partial<Record<CommandCategory, string>> = {
  ai: 'AI',
  mop: 'MOP',
  sftp: 'SFTP',
}

/** Convert a registry Command into a palette row, gated by ActiveContext. */
function rowFromRegistry(cmd: RegistryCommand, onClose: () => void): Row {
  const enabled = cmd.when ? cmd.when(getActiveContext()) : true
  return {
    id: `cmd:${cmd.id}`,
    label: cmd.label,
    category: CATEGORY_LABELS[cmd.category] ?? cmd.category,
    shortcut: currentAcceleratorForCommand(cmd.id, cmd.accelerator),
    description: cmd.description,
    enabled,
    run: () => {
      onClose()
      void dispatchCommand(cmd.id, getActiveContext())
    },
  }
}

function rowFromLegacy(cmd: Command, onClose: () => void): Row {
  return {
    id: `legacy:${cmd.id}`,
    label: cmd.label,
    category: cmd.category ?? 'Other',
    shortcut: cmd.shortcut,
    description: undefined,
    enabled: true,
    run: () => {
      cmd.action()
      onClose()
    },
  }
}

/** Pretty-printer for Tauri accelerator strings (CmdOrCtrl+Shift+P → ⌘⇧P). */
function fmtShortcut(acc: string | undefined): string | undefined {
  if (!acc) return undefined
  // Non-mac platforms get textual Ctrl+... hints instead of mac glyphs.
  if (!isMac()) return displayShortcut(acc)
  return acc
    .replace(/CmdOrCtrl/g, '⌘')
    .replace(/Cmd/g, '⌘')
    .replace(/Ctrl/g, '⌃')
    .replace(/Shift/g, '⇧')
    .replace(/Alt/g, '⌥')
    .replace(/Return/g, '⏎')
    .replace(/\+/g, '')
}

/** Lower is better; -1 = no match. */
function matchRank(row: Row, q: string): number {
  const label = row.label.toLowerCase()
  if (label.startsWith(q)) return 0
  if (label.split(/[\s/·:-]+/).some((word) => word.startsWith(q))) return 1
  if (label.includes(q)) return 2
  if (row.category.toLowerCase().includes(q) || (row.description?.toLowerCase().includes(q) ?? false)) return 3
  return -1
}

export default function CommandPalette({ isOpen, onClose, commands, onNavigate }: CommandPaletteProps) {
  // Re-render when the user rebinds a shortcut so row hints stay current.
  useKeybindings()
  const [search, setSearch] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [hits, setHits] = useState<SearchHit[]>([])
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // Subscribe to both stores so a tab switch / new command registration
  // refreshes the filtered list while the palette is open.
  const registryCommands = useCommandStore((s) => s.commands)
  useActiveContextStore((s) => s)
  const featureValues = useFeatureStore((s) => s.values)

  // Merge registry-sourced rows with legacy prop-sourced rows. Legacy
  // entries with a matching label get dropped to avoid duplicates
  // while App.tsx still hands a partial list through the prop.
  const allRows = useMemo<Row[]>(() => {
    const fromRegistry = Array.from(registryCommands.values())
      .filter((c) => commandVisible(c.id, c.feature))
      .map((c) => rowFromRegistry(c, onClose))
    const registryLabels = new Set(fromRegistry.map((r) => r.label.toLowerCase()))
    const fromLegacy = commands
      .filter((c) => commandVisible(c.id) && !registryLabels.has(c.label.toLowerCase()))
      .map((c) => rowFromLegacy(c, onClose))
    return [...fromRegistry, ...fromLegacy]
    // featureValues: a switch changing while the palette is open refreshes the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registryCommands, commands, onClose, featureValues])

  // Filter + sort. Enabled rows first, then by relevance (label prefix,
  // label word prefix, label substring, category/description match), then
  // alphabetical. Matching label + category + description keeps search forgiving.
  const filteredCommands = useMemo(() => {
    const q = search.trim().toLowerCase()
    const ranked = allRows
      .map((r) => ({ row: r, rank: q ? matchRank(r, q) : 0 }))
      .filter((m) => m.rank >= 0)
    return ranked.sort((a, b) => {
      if (a.row.enabled !== b.row.enabled) return a.row.enabled ? -1 : 1
      if (a.rank !== b.rank) return a.rank - b.rank
      return a.row.label.localeCompare(b.row.label)
    }).map((m) => m.row)
  }, [allRows, search])

  // Entity hits render first, so the single keyboard cursor spans
  // [hits..., commands...]. Index math below uses this offset.
  const hitRows = useMemo<Row[]>(() => hits.map((hit) => ({
    id: `hit:${hit.type}:${hit.id}`,
    label: hit.title,
    category: hit.type,
    shortcut: hit.subtitle,
    description: undefined,
    enabled: true,
    run: () => {
      onNavigate?.(hit)
      onClose()
    },
  })), [hits, onNavigate, onClose])
  const navRows = useMemo<Row[]>(() => [...hitRows, ...filteredCommands], [hitRows, filteredCommands])

  // Debounced entity search
  useEffect(() => {
    const q = search.trim()
    if (!q) {
      setHits([])
      return
    }
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      // Bundled-documentation hits ('doc') have no in-app viewer, so they
      // would be dead rows (NS-APP-25) — leave them out.
      void searchEntities(q, ctrl.signal)
        .then((r) => setHits(r.filter((h) => h.type !== 'doc')))
        .catch(() => setHits([]))
    }, 150)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [search])

  // Reset state when opened
  useEffect(() => {
    if (isOpen) {
      setSearch('')
      setHits([])
      setSelectedIndex(0)
      // Remember who had the keyboard so closing the palette gives it back
      // (an editor, a list row) unless the command that ran moved focus itself.
      const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setTimeout(() => inputRef.current?.focus(), 0)
      return () => {
        setTimeout(() => {
          const active = document.activeElement
          if ((!active || active === document.body) && opener?.isConnected) opener.focus({ preventScroll: true })
        }, 0)
      }
    }
  }, [isOpen])

  // Scroll selected item into view. Query by class rather than indexing
  // `children` — the "Results" section wrapper is a child of the list, so
  // positional indexing was off by one whenever hits were present.
  useEffect(() => {
    if (!listRef.current || navRows.length === 0) return
    const items = listRef.current.querySelectorAll<HTMLElement>('.command-palette-item')
    items[selectedIndex]?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex, navRows.length])

  // Handle keyboard navigation. Disabled rows are skipped on
  // arrow navigation so the user can't accidentally land on
  // (and try to run) an inert entry.
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    switch (e.key) {
      case 'ArrowDown':
      case 'Tab': {
        if (e.key === 'Tab' && e.shiftKey) {
          e.preventDefault()
          // Move up, skipping disabled items
          setSelectedIndex(i => {
            let next = i - 1
            while (next >= 0 && !navRows[next]?.enabled) next--
            return Math.max(next, 0)
          })
          return
        }
        e.preventDefault()
        // Move down, skipping disabled items
        setSelectedIndex(i => {
          let next = i + 1
          while (next < navRows.length && !navRows[next]?.enabled) next++
          return Math.min(next, navRows.length - 1)
        })
        break
      }
      case 'ArrowUp':
        e.preventDefault()
        // Move up, skipping disabled items
        setSelectedIndex(i => {
          let next = i - 1
          while (next >= 0 && !navRows[next]?.enabled) next--
          return Math.max(next, 0)
        })
        break
      case 'Enter': {
        e.preventDefault()
        const target = navRows[selectedIndex]
        if (target?.enabled) target.run()
        break
      }
      case 'Escape':
        e.preventDefault()
        onClose()
        break
    }
  }, [navRows, selectedIndex, onClose])

  // Reset selection when search changes or entity hits land/clear
  useEffect(() => {
    setSelectedIndex(0)
  }, [search, hits])

  if (!isOpen) return null

  return (
    <div className="command-palette-overlay" data-testid="command-palette" onClick={onClose}>
      <div className="command-palette" onClick={e => e.stopPropagation()}>
        <div className="command-palette-input-wrapper">
          <input data-ai-fill="off"
            ref={inputRef}
            type="text"
            className="command-palette-input" data-testid="command-palette-input"
            placeholder="Type a command..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={handleKeyDown}
          />
        </div>
        <div className="command-palette-list" ref={listRef}>
          {hits.length > 0 && (
            <div className="command-palette-section">
              <div className="command-palette-section-title">Results</div>
              {hitRows.map((hit, index) => (
                <div
                  key={hit.id}
                  className={`command-palette-item ${index === selectedIndex ? 'selected' : ''}`}
                  onClick={hit.run}
                  onMouseEnter={() => setSelectedIndex(index)}
                >
                  <span className="command-palette-category">{hit.category}</span>
                  <span className="command-label">{hit.label}</span>
                  {hit.shortcut && (
                    <span className="command-shortcut">{hit.shortcut}</span>
                  )}
                </div>
              ))}
            </div>
          )}
          {filteredCommands.length === 0 && hits.length === 0 ? (
            <div className="command-palette-empty">No commands found</div>
          ) : (
            filteredCommands.map((cmd, i) => {
              const index = hitRows.length + i
              return (
              <div
                key={cmd.id}
                className={`command-palette-item ${index === selectedIndex ? 'selected' : ''} ${cmd.enabled ? '' : 'disabled'}`}
                onClick={() => {
                  if (cmd.enabled) cmd.run()
                }}
                onMouseEnter={() => setSelectedIndex(index)}
                title={cmd.enabled
                  ? cmd.description ?? cmd.label
                  : 'Not available in the current context'}
              >
                <span className="command-palette-category">{cmd.category}</span>
                <span className="command-label">{cmd.label}</span>
                {cmd.shortcut && (
                  <span className="command-shortcut">{fmtShortcut(cmd.shortcut)}</span>
                )}
              </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
