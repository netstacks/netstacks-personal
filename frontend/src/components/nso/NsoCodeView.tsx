import { useEffect, useRef } from 'react'
import Editor, { type OnMount } from '@monaco-editor/react'
import { useEditorFontSettings } from '../../hooks/useEditorFontSettings'

export type NsoCodeLanguage = 'netcli' | 'json' | 'xml' | 'plaintext'

interface Props {
  value: string
  language: NsoCodeLanguage
  /** Stable per document, so Monaco keeps view state per device/format. */
  path: string
  wrap?: boolean
  /** Inline use: size to this many lines (160px to 520px) instead of filling the parent. */
  lines?: number
  /** Whole-line highlights (1-based, inclusive), e.g. the service overlay. */
  decorations?: NsoCodeDecoration[]
  /** Told which lines are selected (null when nothing is). */
  onSelectLines?: (range: { from: number; to: number } | null) => void
}

export interface NsoCodeDecoration {
  start: number
  end: number
  /** Line background class. */
  className: string
  /** Gutter marker class. */
  gutterClassName?: string
  /** Shown on hover (markdown). */
  hover?: string
  /** Mark in the scrollbar's overview ruler. */
  rulerColor?: string
}

type Ed = Parameters<OnMount>[0]
type Monaco = Parameters<OnMount>[1]

/**
 * Read-only code view for NSO output (configs, payloads): the same Monaco
 * setup as Docs and config backups — highlighting, folding, Cmd/Ctrl+F —
 * and it fills whatever box it is given.
 */
export default function NsoCodeView({ value, language, path, wrap = false, lines, decorations, onSelectLines }: Props) {
  const font = useEditorFontSettings()
  const editorRef = useRef<{ ed: Ed; monaco: Monaco } | null>(null)
  const collection = useRef<ReturnType<Ed['createDecorationsCollection']> | null>(null)
  const selectCb = useRef(onSelectLines)
  selectCb.current = onSelectLines

  const apply = () => {
    const e = editorRef.current
    if (!e) return
    const list = (decorations ?? []).map(d => ({
      range: new e.monaco.Range(d.start, 1, d.end, 1),
      options: {
        isWholeLine: true,
        className: d.className,
        linesDecorationsClassName: d.gutterClassName,
        hoverMessage: d.hover ? { value: d.hover } : undefined,
        overviewRuler: d.rulerColor ? { color: d.rulerColor, position: e.monaco.editor.OverviewRulerLane.Left } : undefined,
      },
    }))
    if (!collection.current) collection.current = e.ed.createDecorationsCollection(list)
    else collection.current.set(list)
  }
  useEffect(apply, [decorations, value]) // eslint-disable-line react-hooks/exhaustive-deps

  const onMount: OnMount = (ed, monaco) => {
    editorRef.current = { ed, monaco }
    ed.onDidChangeCursorSelection(ev => {
      const s = ev.selection
      selectCb.current?.(s.isEmpty() ? null : { from: s.startLineNumber, to: s.endLineNumber })
    })
    apply()
  }
  return (
    <div
      className={`nso-code-view${lines !== undefined ? ' nso-code-view--inline' : ''}`}
      style={lines !== undefined ? { height: Math.min(520, Math.max(160, lines * 19 + 24)) } : undefined}
    >
      <Editor
        height="100%"
        language={language}
        path={path}
        value={value}
        theme="vs-dark"
        onMount={onMount}
        options={{
          readOnly: true,
          domReadOnly: true,
          minimap: { enabled: value.length > 20_000 },
          lineNumbers: 'on',
          lineNumbersMinChars: 3,
          lineDecorationsWidth: 6,
          folding: true,
          wordWrap: wrap ? 'on' : 'off',
          renderLineHighlight: 'none',
          scrollBeyondLastLine: false,
          automaticLayout: true,
          padding: { top: 8, bottom: 8 },
          ...font,
        }}
      />
    </div>
  )
}
