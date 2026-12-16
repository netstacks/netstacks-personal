import { useEffect, useMemo, useState } from 'react'
import { getNsoModel, runNsoAction } from '../../../api/nso'
import { getErrorMessage } from '../../../api/errors'
import { copyToClipboard } from '../../../lib/clipboard'
import {
  cliCDeviceText, cliCDeviceToSet, modificationsOptions, modificationsText, parseCliCModifications,
} from '../../../lib/nsoModifications'
import { showToast } from '../../Toast'
import NsoCodeView, { type NsoCodeDecoration } from '../NsoCodeView'
import NsoFormattedText from '../NsoFormattedText'

/** cli = device commands (from cli-c), set = set/delete lines (from cli-c), diff = NSO's +/- (cli), xml. */
type View = 'cli' | 'set' | 'diff' | 'xml'
const VIEWS: { id: View; label: string; outformat: string; title: string }[] = [
  { id: 'cli', label: 'Device CLI', outformat: 'cli-c', title: 'Commands per device, as you would paste them into its CLI' },
  { id: 'set', label: 'Set', outformat: 'cli-c', title: 'One set (or delete) command per leaf, with its full path' },
  { id: 'diff', label: 'NSO diff', outformat: 'cli', title: "NSO's own diff: + added, - removed" },
  { id: 'xml', label: 'XML', outformat: 'xml', title: 'The modifications as XML (can be pasted into a Transaction)' },
]
const VIEW_KEY = 'nso.modifications.view'
const FILTER_AT = 4

interface Props {
  sourceId: string
  /** Keypath of the service instance. */
  baseKeypath: string
  moduleOf?: (prefix: string) => string
}

interface Fetched { key: string; text: string | null; error: string | null }

/**
 * What a service instance wrote, from NSO's `get-modifications`: per device,
 * as device commands or set commands, or as NSO's own diff or XML. The views
 * and options are the ones the action's model offers.
 */
export default function NsoModificationsView({ sourceId, baseKeypath, moduleOf }: Props) {
  const [view, setView] = useState<View>(() => (localStorage.getItem(VIEW_KEY) as View | null) ?? 'cli')
  const [reverse, setReverse] = useState(false)
  const [options, setOptions] = useState<{ formats: string[]; reverse: boolean } | null>(null)
  const [fetched, setFetched] = useState<Record<string, Fetched>>({})
  const [filter, setFilter] = useState('')
  const [nonce, setNonce] = useState(0)
  const action = `${baseKeypath}/get-modifications`

  useEffect(() => {
    let cancelled = false
    setOptions(null)
    setFetched({})
    getNsoModel(sourceId, action, { levels: 4 })
      .then(m => { if (!cancelled) setOptions(modificationsOptions((m.schema as { data?: object }).data ?? {})) })
      // No readable model: offer every view and let NSO answer.
      .catch(() => { if (!cancelled) setOptions({ formats: [], reverse: false }) })
    return () => { cancelled = true }
  }, [sourceId, action])

  const views = options && options.formats.length > 0 ? VIEWS.filter(v => options.formats.includes(v.outformat)) : VIEWS
  const current = views.find(v => v.id === view) ?? views[0]
  const key = `${current.outformat}|${reverse ? 'reverse' : 'forward'}|${nonce}`
  const result = fetched[key]

  useEffect(() => {
    if (!options || fetched[key]) return
    let cancelled = false
    const input: Record<string, unknown> = { outformat: current.outformat }
    if (reverse) input.reverse = [null]
    runNsoAction(sourceId, action, input, moduleOf)
      .then(res => {
        const entry = res.ok
          ? { key, text: modificationsText(res.data), error: null }
          : { key, text: null, error: res.error ?? `NSO returned HTTP ${res.status}` }
        if (!cancelled) setFetched(f => ({ ...f, [key]: entry }))
      })
      .catch(err => { if (!cancelled) setFetched(f => ({ ...f, [key]: { key, text: null, error: getErrorMessage(err, 'get-modifications failed') } })) })
    return () => { cancelled = true }
  }, [options, key]) // eslint-disable-line react-hooks/exhaustive-deps

  const parsed = useMemo(() => (result?.text && current.outformat === 'cli-c' ? parseCliCModifications(result.text) : null), [result, current.outformat])
  const devices = useMemo(() => (parsed?.devices ?? []).map(d => ({
    name: d.name,
    text: current.id === 'set' ? cliCDeviceToSet(d).join('\n') : cliCDeviceText(d),
  })), [parsed, current.id])
  const shown = devices.filter(d => !filter.trim() || d.name.toLowerCase().includes(filter.trim().toLowerCase()))

  const choose = (v: View) => { setView(v); localStorage.setItem(VIEW_KEY, v) }
  const copy = (text: string) => void copyToClipboard(text, { source: 'app-copy' }).then(ok => ok && showToast('Copied', 'success'))
  const allText = parsed
    ? shown.map(d => `${current.id === 'set' ? '#' : '!'} ${d.name}\n${d.text}`).join('\n\n')
    : result?.text ?? ''

  const diffMarks: NsoCodeDecoration[] | undefined = useMemo(() => {
    if (current.id !== 'diff' || !result?.text) return undefined
    const marks: NsoCodeDecoration[] = []
    result.text.split('\n').forEach((l, i) => {
      if (l.startsWith('+')) marks.push({ start: i + 1, end: i + 1, className: 'nso-diff-add' })
      else if (l.startsWith('-')) marks.push({ start: i + 1, end: i + 1, className: 'nso-diff-del' })
    })
    return marks
  }, [current.id, result])

  return (
    <div className="nso-mods">
      <div className="nso-mods-toolbar">
        <div className="nso-segmented" role="radiogroup" aria-label="Modifications view">
          {views.map(v => (
            <button key={v.id} role="radio" aria-checked={current.id === v.id} title={v.title}
              className={`nso-segmented-item${current.id === v.id ? ' is-active' : ''}`} onClick={() => choose(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
        {options?.reverse && (
          <label className="nso-mods-check" title="The commands that would remove what this service wrote">
            <input type="checkbox" checked={reverse} onChange={e => setReverse(e.target.checked)} /> Reverse (undo)
          </label>
        )}
        {devices.length >= FILTER_AT && (
          <input className="ns-input nso-mods-filter" type="search" aria-label="Filter devices" placeholder={`Filter ${devices.length} devices`} value={filter} onChange={e => setFilter(e.target.value)} />
        )}
        <span className="nso-toolbar-spacer" />
        <button className="ns-btn ns-btn--small" onClick={() => copy(allText)} disabled={!allText}>Copy all</button>
        <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => setNonce(n => n + 1)} disabled={!result}>Refresh</button>
      </div>

      {!result ? (
        <p className="form-hint">Asking NSO for this service's modifications…</p>
      ) : result.error ? (
        <div className="nso-error" role="alert">{result.error}</div>
      ) : !result.text ? (
        <p className="form-hint">NSO has no modifications recorded for this service{reverse ? ' to reverse' : ''}.</p>
      ) : parsed ? (
        <>
          <p className="form-hint nso-mods-summary">
            {reverse ? 'Commands that would undo this service on ' : 'Changes this service made on '}
            {devices.length} device{devices.length === 1 ? '' : 's'}
            {current.id === 'set' ? ' as set commands' : ', as each device\'s CLI shows them'}.
          </p>
          {shown.map(d => (
            <section key={d.name} className="nso-mods-device" aria-label={`Changes on ${d.name}`}>
              <header className="nso-mods-device-head">
                <h5 className="nso-dryrun-device-name">{d.name}</h5>
                <span className="nso-tree-count">{d.text.split('\n').length} lines</span>
                <span className="nso-toolbar-spacer" />
                <button className="ns-btn ns-btn--small ns-btn--ghost" aria-label={`Copy commands for ${d.name}`} onClick={() => copy(d.text)}>Copy</button>
              </header>
              <NsoCodeView value={d.text} language="netcli" path={`nso://${sourceId}${baseKeypath}/modifications/${d.name}.${current.id}${reverse ? '.rev' : ''}`} lines={d.text.split('\n').length} />
            </section>
          ))}
          {parsed.other.length > 0 && (
            <details className="nso-mods-other">
              <summary>Other NSO data this service wrote ({parsed.other.length})</summary>
              <pre className="nso-output">{parsed.other.map(o => o.text).join('\n')}</pre>
            </details>
          )}
        </>
      ) : current.id === 'xml' ? (
        <NsoFormattedText text={result.text} path={`nso://${sourceId}${baseKeypath}/modifications.xml`} />
      ) : (
        <NsoCodeView value={result.text} language="netcli" path={`nso://${sourceId}${baseKeypath}/modifications.${current.outformat}`} lines={result.text.split('\n').length} decorations={diffMarks} />
      )}
    </div>
  )
}
