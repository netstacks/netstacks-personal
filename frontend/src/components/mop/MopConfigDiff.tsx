// MopConfigDiff — the Review tab's config change view. A read-only Monaco
// DiffEditor when the full before/after text is known; otherwise the plain
// added/removed lines.

import { DiffEditor } from '@monaco-editor/react';
import type { SnapshotDiff } from '../../api/mop';
import { useEditorFontSettings } from '../../hooks/useEditorFontSettings';
import { useMonacoTheme } from '../../lib/monacoThemes'

export default function MopConfigDiff({ diff }: { diff: SnapshotDiff }) {
  const monacoTheme = useMonacoTheme()
  const font = useEditorFontSettings();
  if (diff.pre_text != null && diff.post_text != null) {
    const lines = Math.max(diff.pre_text.split('\n').length, diff.post_text.split('\n').length);
    return (
      <div className="mop-review-diff-monaco" style={{ height: Math.min(520, Math.max(160, lines * 19 + 24)) }}>
        <DiffEditor
          height="100%"
          language="netcli"
          original={diff.pre_text}
          modified={diff.post_text}
          theme={monacoTheme}
          options={{
            readOnly: true,
            originalEditable: false,
            renderSideBySide: false,
            automaticLayout: true,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            ariaLabel: 'Config changes',
            ...font,
          }}
        />
      </div>
    );
  }
  return (
    <pre className="mop-review-diff-code">
      {diff.lines_removed.map((line, i) => (
        <div key={`r-${i}`} className="mop-review-diff-removed">- {line}</div>
      ))}
      {diff.lines_added.map((line, i) => (
        <div key={`a-${i}`} className="mop-review-diff-added">+ {line}</div>
      ))}
    </pre>
  );
}
