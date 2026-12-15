import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import './nso.css'

interface Props {
  /** Key for the remembered width (one per section). */
  id: string
  /** Initial width of the first pane, in px. */
  defaultWidth?: number
  minWidth?: number
  /** Narrowest the second pane may get (defaults to minWidth). */
  minSecond?: number
  /** Show only the second pane. */
  single?: boolean
  className?: string
  children: [ReactNode, ReactNode]
}

const STEP = 24
const storageKey = (id: string) => `nso.split.${id}`

function stored(id: string, fallback: number): number {
  const n = Number(localStorage.getItem(storageKey(id)))
  return Number.isFinite(n) && n > 0 ? n : fallback
}

/** Two panes side by side with a draggable divider; the width is remembered per `id`. */
export default function NsoSplit({ id, defaultWidth = 320, minWidth = 180, minSecond, single, className, children }: Props) {
  const minRight = minSecond ?? minWidth
  const [first, second] = Children.toArray(children)
  const [width, setWidth] = useState(() => stored(id, defaultWidth))
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ startX: number; startWidth: number } | null>(null)

  const clamp = useCallback((w: number) => {
    const total = ref.current?.clientWidth || 0
    const max = total > 0 ? Math.max(minWidth, total - minRight - 6) : Infinity
    return Math.round(Math.min(Math.max(w, minWidth), max))
  }, [minWidth, minRight])

  useEffect(() => { localStorage.setItem(storageKey(id), String(width)) }, [id, width])

  // The stored width yields to the container: both panes keep their minimum
  // when the window or the surrounding panel shrinks.
  const [total, setTotal] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([entry]) => setTotal(entry.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [single])
  const shown = total > 0 ? Math.round(Math.max(minWidth, Math.min(width, total - minRight - 6))) : width

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!drag.current) return
      setWidth(clamp(drag.current.startWidth + e.clientX - drag.current.startX))
    }
    const up = () => {
      if (!drag.current) return
      drag.current = null
      document.body.style.removeProperty('cursor')
      document.body.style.removeProperty('user-select')
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [clamp])

  if (single) return <div className={`nso-split nso-split--single${className ? ` ${className}` : ''}`} data-testid="nso-split">{second}</div>

  return (
    <div
      ref={ref}
      className={`nso-split nso-split--resizable${className ? ` ${className}` : ''}`}
      style={{ gridTemplateColumns: `${shown}px 6px minmax(0, 1fr)` }}
      data-testid="nso-split"
    >
      {first}
      <div
        className="nso-split-handle"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panes"
        aria-valuenow={shown}
        tabIndex={0}
        onPointerDown={e => {
          drag.current = { startX: e.clientX, startWidth: shown }
          document.body.style.cursor = 'col-resize'
          document.body.style.userSelect = 'none'
        }}
        onDoubleClick={() => setWidth(clamp(defaultWidth))}
        onKeyDown={e => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); setWidth(clamp(shown - STEP)) }
          if (e.key === 'ArrowRight') { e.preventDefault(); setWidth(clamp(shown + STEP)) }
        }}
      >
        <span className="nso-split-grip" aria-hidden="true" />
      </div>
      {second}
    </div>
  )
}
