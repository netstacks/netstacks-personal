import { useState } from 'react'
import { classifyNsoOutput } from '../../../lib/nsoDevice'
import { formatNsoText } from '../../../lib/nsoFormat'
import NsoFormattedText from '../NsoFormattedText'

export interface NsoOutputResult { ok: boolean; status: number; data: unknown; error: string | null }

const isScalar = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v)
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isNumeric = (v: unknown) => typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v))
/** Drop the `module:` part of RFC 7951 member names for display. */
const label = (k: string) => k.replace(/^[^:]+:/, '')

function scalarText(v: unknown): string {
  if (v === null) return '—'
  if (Array.isArray(v) && v.length === 1 && v[0] === null) return '✓' // YANG empty leaf
  return String(v)
}

function Table({ rows }: { rows: Record<string, unknown>[] }) {
  const cols: string[] = []
  for (const r of rows) for (const [k, v] of Object.entries(r)) if (isScalar(v) && !cols.includes(k)) cols.push(k)
  const nested = rows.some(r => Object.values(r).some(v => !isScalar(v)))
  return (
    <div className="nso-table-wrap">
      <table className="nso-table">
        <thead><tr>{cols.map(c => <th key={c}>{label(c)}</th>)}{nested && <th />}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {cols.map(c => <td key={c} className={isNumeric(r[c]) ? 'nso-num' : undefined}>{c in r ? scalarText(r[c]) : ''}</td>)}
              {nested && (
                <td>
                  {Object.entries(r).filter(([, v]) => !isScalar(v)).map(([k, v]) => <TreeNode key={k} name={k} value={v} depth={1} />)}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TreeNode({ name, value, depth }: { name: string; value: unknown; depth: number }) {
  const [open, setOpen] = useState(depth < 2)
  // Multi-line text (CLI output, preformatted leaves) keeps its line breaks.
  if (typeof value === 'string' && (value.includes('\n') || formatNsoText(value).language !== 'plaintext')) {
    return (
      <div className="nso-tree-leaf nso-tree-leaf--block">
        <span className="nso-tree-key">{label(name)}</span>
        <NsoFormattedText text={value} />
      </div>
    )
  }
  if (isScalar(value) || (Array.isArray(value) && value.every(isScalar))) {
    return (
      <div className="nso-tree-leaf">
        <span className="nso-tree-key">{label(name)}</span>
        <span className="nso-tree-value">{Array.isArray(value) ? value.map(scalarText).join(', ') : scalarText(value)}</span>
      </div>
    )
  }
  const count = Array.isArray(value) ? value.length : Object.keys(value as object).length
  return (
    <div className="nso-tree-branch">
      <button className="nso-tree-toggle" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {open ? '▾' : '▸'} {label(name)} <span className="nso-tree-count">{Array.isArray(value) ? `${count} entries` : ''}</span>
      </button>
      {open && (
        <div className="nso-tree-children">
          {Array.isArray(value)
            ? (value.every(isObj) ? <Table rows={value} /> : value.map((v, i) => <TreeNode key={i} name={`[${i}]`} value={v} depth={depth + 1} />))
            : Object.entries(value as object).map(([k, v]) => <TreeNode key={k} name={k} value={v} depth={depth + 1} />)}
        </div>
      )}
    </div>
  )
}

/** How NSO answered: an error, terminal text, a structured tree, or nothing. */
export default function NsoOutputView({ result, loading }: { result: NsoOutputResult | null; loading?: boolean }) {
  if (loading) return <p className="form-hint">Waiting for NSO…</p>
  if (!result) return null
  if (!result.ok) {
    return (
      <div className="nso-error nso-output-error" role="alert">
        <div>{result.error || 'NSO returned an error'}</div>
        <div className="nso-output-status">HTTP {result.status}</div>
      </div>
    )
  }
  const out = classifyNsoOutput(result.data)
  if (out.kind === 'empty') return <p className="form-hint">The device returned no data</p>
  if (out.kind === 'text') {
    if (!out.prompt && formatNsoText(out.text).language !== 'plaintext') return <NsoFormattedText text={out.text} />
    return (
      <pre className="nso-output nso-output--tall" tabIndex={0}>
        {out.text}
        {out.prompt && <span className="nso-output-prompt">{`${out.text ? '\n' : ''}${out.prompt}`}</span>}
      </pre>
    )
  }
  const v = out.value
  return (
    <div className="nso-output-tree">
      {Array.isArray(v)
        ? (v.every(isObj) ? <Table rows={v} /> : <TreeNode name="result" value={v} depth={0} />)
        : Object.entries(v as object).map(([k, val]) => <TreeNode key={k} name={k} value={val} depth={0} />)}
    </div>
  )
}
