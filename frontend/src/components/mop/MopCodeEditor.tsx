// MopCodeEditor — a small editable Monaco box for the MOP editors (pasted
// config, NSO payloads, action input). Auto-sizes between minLines and
// maxLines, follows the user's editor font settings, and offers a Format
// button for JSON and XML.

import { useState } from 'react';
import Editor from '@monaco-editor/react';
import { useEditorFontSettings } from '../../hooks/useEditorFontSettings';
import { formatXml } from '../../languages/xmlFormat';
import type { NsoCodeLanguage } from '../nso/NsoCodeView';
import { useMonacoTheme } from '../../lib/monacoThemes';

export interface MopCodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language: NsoCodeLanguage;
  minLines?: number;
  maxLines?: number;
  readOnly?: boolean;
  ariaLabel: string;
  placeholder?: string;
}

const LINE_PX = 19;
const PAD_PX = 16;

/** Format `text` for `language`; throws a readable message when it cannot. */
function formatCode(text: string, language: NsoCodeLanguage): string {
  if (language === 'json') return JSON.stringify(JSON.parse(text), null, 2);
  if (language === 'xml') return formatXml(text);
  return text;
}

export default function MopCodeEditor({
  value, onChange, language, minLines = 3, maxLines = 20, readOnly = false, ariaLabel, placeholder,
}: MopCodeEditorProps) {
  const monacoTheme = useMonacoTheme();
  const font = useEditorFontSettings();
  const [error, setError] = useState<string | null>(null);
  const canFormat = !readOnly && (language === 'json' || language === 'xml');
  const lines = Math.min(maxLines, Math.max(minLines, value.split('\n').length));

  const format = () => {
    if (!value.trim()) return;
    try {
      const next = formatCode(value, language);
      setError(null);
      if (next !== value) onChange(next);
    } catch (e) {
      setError(`Not valid ${language.toUpperCase()}: ${(e as Error).message}`);
    }
  };

  return (
    <div className="mop-code-editor">
      <div className="mop-code-editor-box" style={{ height: lines * LINE_PX + PAD_PX }}>
        <Editor
          height="100%"
          language={language}
          value={value}
          theme={monacoTheme}
          onChange={v => { setError(null); onChange(v ?? ''); }}
          options={{
            readOnly,
            ariaLabel,
            placeholder,
            minimap: { enabled: false },
            lineNumbers: 'on',
            lineNumbersMinChars: 3,
            lineDecorationsWidth: 6,
            folding: false,
            renderLineHighlight: 'none',
            scrollBeyondLastLine: false,
            automaticLayout: true,
            padding: { top: 6, bottom: 6 },
            ...font,
          }}
        />
      </div>
      {canFormat && (
        <div className="mop-code-editor-bar">
          <button type="button" className="ns-btn ns-btn--small" onClick={format}>Format</button>
        </div>
      )}
      {error && <p className="mop-nso-step-error" role="alert">{error}</p>}
    </div>
  );
}
