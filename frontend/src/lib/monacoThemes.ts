// Monaco editor themes for the app look (lib/look.ts).
//   Classic: 'vs-dark' everywhere, as before.
//   Modern:  v2 surfaces, following the app's light/dark theme.
// Monaco's theme is global, so every editor passes useMonacoTheme().
import { useSyncExternalStore } from 'react'
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api'

export const MODERN_DARK_THEME = 'netstacks-modern-dark'
export const MODERN_LIGHT_THEME = 'netstacks-modern-light'

/** Define the Modern themes once, at startup (main.tsx). */
export function registerMonacoThemes(monaco: typeof Monaco): void {
  monaco.editor.defineTheme(MODERN_DARK_THEME, {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#161b22',
      'editor.foreground': '#e6edf3',
      'editorGutter.background': '#161b22',
      'editorLineNumber.foreground': '#6e7a8a',
      'editorLineNumber.activeForeground': '#c9d3de',
      'editor.lineHighlightBackground': '#1c222b',
      'editor.lineHighlightBorder': '#1c222b',
      'editor.selectionBackground': '#1f3f6b',
      'editor.inactiveSelectionBackground': '#1b2a3f',
      'editorCursor.foreground': '#6cb0ff',
      'editorIndentGuide.background1': '#262d36',
      'editorIndentGuide.activeBackground1': '#3a4350',
      'editorWidget.background': '#1c222b',
      'editorWidget.border': '#2f3742',
      'editorSuggestWidget.background': '#1c222b',
      'editorSuggestWidget.border': '#2f3742',
      'editorSuggestWidget.selectedBackground': '#1b2a3f',
      'editorHoverWidget.background': '#1c222b',
      'editorHoverWidget.border': '#2f3742',
      'input.background': '#161b22',
      'input.border': '#3a4350',
      'focusBorder': '#1f6fd1',
      'minimap.background': '#161b22',
      'scrollbarSlider.background': '#3a435066',
      'scrollbarSlider.hoverBackground': '#3a4350aa',
      'scrollbarSlider.activeBackground': '#4a5462',
      'diffEditor.insertedTextBackground': '#5cc98a26',
      'diffEditor.removedTextBackground': '#ff7a7026',
    },
  })

  monaco.editor.defineTheme(MODERN_LIGHT_THEME, {
    base: 'vs',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#1f2a37',
      'editorGutter.background': '#ffffff',
      'editorLineNumber.foreground': '#8a94a3',
      'editorLineNumber.activeForeground': '#3b4552',
      'editor.lineHighlightBackground': '#f5f7f9',
      'editor.lineHighlightBorder': '#f5f7f9',
      'editor.selectionBackground': '#cfe1fa',
      'editor.inactiveSelectionBackground': '#e3eefc',
      'editorCursor.foreground': '#1f6fd1',
      'editorIndentGuide.background1': '#e6eaef',
      'editorIndentGuide.activeBackground1': '#c3ccd6',
      'editorWidget.background': '#ffffff',
      'editorWidget.border': '#d5dbe2',
      'editorSuggestWidget.background': '#ffffff',
      'editorSuggestWidget.border': '#d5dbe2',
      'editorSuggestWidget.selectedBackground': '#e3eefc',
      'editorHoverWidget.background': '#ffffff',
      'editorHoverWidget.border': '#d5dbe2',
      'input.background': '#ffffff',
      'input.border': '#cfd6de',
      'focusBorder': '#1f6fd1',
      'minimap.background': '#ffffff',
      'scrollbarSlider.background': '#8a94a344',
      'scrollbarSlider.hoverBackground': '#8a94a377',
      'scrollbarSlider.activeBackground': '#8a94a399',
      'diffEditor.insertedTextBackground': '#2fb36a26',
      'diffEditor.removedTextBackground': '#b4231826',
    },
  })
}

function currentMonacoTheme(): string {
  const root = document.documentElement
  if (root.dataset.look !== 'modern') return 'vs-dark'
  return root.dataset.theme === 'light' ? MODERN_LIGHT_THEME : MODERN_DARK_THEME
}

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-look', 'data-theme'] })
  return () => observer.disconnect()
}

/** The Monaco theme name for the current look and light/dark theme; live. */
export function useMonacoTheme(): string {
  return useSyncExternalStore(subscribe, currentMonacoTheme, () => 'vs-dark')
}
