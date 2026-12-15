import { useId } from 'react'
import { formatNsoText } from '../../lib/nsoFormat'
import NsoCodeView from './NsoCodeView'

interface Props {
  text: string
  /** Monaco model path; unique per instance by default. */
  path?: string
  /** Shown as plain text (CLI output). */
  className?: string
  /** Pretty-printed JSON/XML is highlighted in a code view; the rest stays in a <pre>. */
  wrap?: boolean
}

/** NSO output as text: JSON and XML pretty-printed and highlighted, CLI text as-is. */
export default function NsoFormattedText({ text, path, className = 'nso-output nso-output--tall', wrap }: Props) {
  const id = useId()
  const out = formatNsoText(text)
  if (out.language === 'plaintext') return <pre className={className} tabIndex={0}>{text}</pre>
  return <NsoCodeView value={out.text} language={out.language} path={path ?? `nso://output/${id}`} wrap={wrap} lines={out.text.split('\n').length} />
}
