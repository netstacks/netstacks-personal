import { useEffect, useMemo, useRef, useState } from 'react'
import { nsoRestconf, renderNsoOutput, type NsoDryRunFormat } from '../../../api/nso'
import { getErrorMessage } from '../../../api/errors'
import { formatNsoText, nsoDryRunDevices, type NsoDryRunDevice } from '../../../lib/nsoFormat'
import {
  detectPayloadFormat, prepareTransaction, TRANSACTION_METHOD, type NsoPayloadFormat, type NsoTransactionOperation,
} from '../../../lib/nsoTransaction'
import { confirmDialog } from '../../ConfirmDialog'
import { showToast } from '../../Toast'
import NsoFormattedText from '../NsoFormattedText'
import { notifyNsoServicesChanged } from '../nsoEvents'

const OPERATIONS: { id: NsoTransactionOperation; label: string; title: string }[] = [
  { id: 'merge', label: 'Merge', title: 'Like `load merge`: add and change what the payload holds, keep everything else (PATCH)' },
  { id: 'replace', label: 'Replace', title: 'Like `load replace` on one node: the node at the target path becomes exactly the payload (PUT)' },
  { id: 'create', label: 'Create', title: 'Create new data; fails if any of it already exists (POST)' },
]
const draftKey = (sourceId: string) => `nso.transaction.draft.${sourceId}`

interface Draft { text: string; operation: NsoTransactionOperation; path: string; format: NsoPayloadFormat | 'auto' }
const EMPTY: Draft = { text: '', operation: 'merge', path: '/data', format: 'auto' }

function readDraft(sourceId: string): Draft {
  try {
    const raw = localStorage.getItem(draftKey(sourceId))
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Draft>) } : EMPTY
  } catch {
    return EMPTY
  }
}

interface Result {
  signature: string
  kind: 'dry-run' | 'commit'
  ok: boolean
  note?: string
  text: string
  devices?: NsoDryRunDevice[]
}

interface Props {
  sourceId: string
  /** The NSO server's name, for the commit confirmation. */
  sourceName?: string
}

/**
 * Paste JSON or XML and apply it as one NSO transaction, the way `load merge`
 * or `load replace` would: dry-run it to see what reaches each device, then
 * commit. Nothing is staged in NSO until Commit.
 */
export default function NsoTransactionSection({ sourceId, sourceName }: Props) {
  const [draft, setDraft] = useState<Draft>(() => readDraft(sourceId))
  const [dryFormat, setDryFormat] = useState<NsoDryRunFormat>('native')
  const [busy, setBusy] = useState<'dry-run' | 'commit' | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => { setDraft(readDraft(sourceId)); setResult(null) }, [sourceId])
  const update = (patch: Partial<Draft>) => setDraft(d => {
    const next = { ...d, ...patch }
    try { localStorage.setItem(draftKey(sourceId), JSON.stringify(next)) } catch { /* storage full: keep in memory */ }
    return next
  })

  const detected = detectPayloadFormat(draft.text)
  const format = draft.format === 'auto' ? detected : draft.format
  const prepared = useMemo(
    () => prepareTransaction({ text: draft.text, operation: draft.operation, path: draft.path, format: format ?? undefined }),
    [draft.text, draft.operation, draft.path, format],
  )
  const signature = prepared.ok ? JSON.stringify(prepared.request) : ''
  const freshDryRun = result && result.kind === 'dry-run' && result.ok && result.signature === signature
  const working = busy !== null
  const method = TRANSACTION_METHOD[draft.operation]

  const runDryRun = async () => {
    if (!prepared.ok) return
    setBusy('dry-run')
    try {
      const res = await nsoRestconf(sourceId, { ...prepared.request, dry_run: dryFormat })
      const devices = res.ok && res.dry_run_confirmed ? nsoDryRunDevices(res.data) : null
      setResult({
        signature,
        kind: 'dry-run',
        ok: res.ok && res.dry_run_confirmed,
        note: res.ok && !res.dry_run_confirmed
          ? 'NSO accepted the request but did not return a dry-run result, so it may have been applied. Check NSO before going on.'
          : res.ok && devices?.length === 0 ? 'NSO accepted the payload; it changes nothing on any device.' : undefined,
        text: devices ? '' : renderNsoOutput(res),
        devices: devices ?? undefined,
      })
    } catch (err) {
      setResult({ signature, kind: 'dry-run', ok: false, text: getErrorMessage(err, 'Dry-run failed') })
    } finally {
      setBusy(null)
    }
  }

  const commit = async () => {
    if (!prepared.ok) return
    const ok = await confirmDialog({
      title: `Commit to ${sourceName ?? 'NSO'}?`,
      body: (
        <>
          <pre className="nso-confirm-cmd">{`${method} /restconf${prepared.request.path}`}</pre>
          <p>{freshDryRun
            ? 'NSO will apply this payload and push the result to the devices shown in the dry-run.'
            : 'This exact payload was not dry-run. NSO will apply it and push the result to every device it touches.'}</p>
        </>
      ),
      confirmLabel: 'Commit',
      destructive: !freshDryRun,
    })
    if (!ok) return
    setBusy('commit')
    try {
      const res = await nsoRestconf(sourceId, prepared.request)
      if (!res.ok) {
        setResult({ signature: '', kind: 'commit', ok: false, text: `Commit failed: ${res.error ?? `HTTP ${res.status}`}` })
        showToast('NSO rejected the commit', 'error')
        return
      }
      setResult({ signature: '', kind: 'commit', ok: true, text: '', note: `Committed to ${sourceName ?? 'NSO'}.` })
      showToast('Committed to NSO', 'success')
      notifyNsoServicesChanged()
    } catch (err) {
      showToast(getErrorMessage(err, 'Commit failed'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const pretty = () => {
    const out = formatNsoText(draft.text)
    if (out.language !== 'plaintext') update({ text: out.text })
  }
  const loadFile = async (file: File | undefined) => {
    if (!file) return
    update({ text: await file.text() })
    setResult(null)
  }

  return (
    <div className="nso-tx">
      <div className="nso-tx-head">
        <div className="nso-editor-group" role="toolbar" aria-label="Transaction">
          <div className="nso-segmented" role="radiogroup" aria-label="Operation">
            {OPERATIONS.map(o => (
              <button key={o.id} role="radio" aria-checked={draft.operation === o.id} title={o.title}
                className={`nso-segmented-item${draft.operation === o.id ? ' is-active' : ''}`} onClick={() => update({ operation: o.id })} disabled={working}>
                {o.label} <span className="nso-tx-method">{TRANSACTION_METHOD[o.id]}</span>
              </button>
            ))}
          </div>
          <input className="ns-input nso-tx-path" aria-label="Target path" title="RESTCONF data path the payload applies to, e.g. /data or /data/tailf-ncs:devices/device=r1"
            value={draft.path} onChange={e => update({ path: e.target.value })} spellCheck={false} disabled={working} />
          <select className="ns-select" aria-label="Payload format" value={draft.format} onChange={e => update({ format: e.target.value as Draft['format'] })} disabled={working}>
            <option value="auto">Auto-detect</option>
            <option value="json">JSON</option>
            <option value="xml">XML</option>
          </select>
        </div>
        <div className="nso-editor-group" role="toolbar" aria-label="Apply">
          <select className="ns-select" aria-label="Dry-run format" value={dryFormat} onChange={e => setDryFormat(e.target.value as NsoDryRunFormat)} disabled={working}>
            <option value="native">Device commands</option>
            <option value="cli">NSO diff</option>
            <option value="xml">XML</option>
          </select>
          <button className="ns-btn ns-btn--small" onClick={() => void runDryRun()} disabled={working || !prepared.ok}>
            {busy === 'dry-run' ? 'Running dry-run…' : 'Dry-run'}
          </button>
          <button className="ns-btn ns-btn--small ns-btn--primary" onClick={() => void commit()} disabled={working || !prepared.ok}>
            {busy === 'commit' ? 'Committing…' : 'Commit'}
          </button>
        </div>
      </div>

      <div className="nso-tx-status">
        {draft.text.trim() && (
          <span className="nso-tx-detected">
            {format ? format.toUpperCase() : 'Unknown format'}{draft.format === 'auto' && format ? ' (detected)' : ''}
          </span>
        )}
        <code className="nso-tx-target">{method} /restconf{draft.path.trim() || '/data'}</code>
        <span className="nso-toolbar-spacer" />
        <div className="nso-tx-tools" role="toolbar" aria-label="Payload">
          <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={pretty} disabled={working || !detected}>Format</button>
          <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => fileRef.current?.click()} disabled={working}>Open file…</button>
          <input ref={fileRef} type="file" accept=".json,.xml,application/json,application/xml,text/xml" hidden onChange={e => { void loadFile(e.target.files?.[0]); e.target.value = '' }} />
          <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => { update({ text: '' }); setResult(null) }} disabled={working || !draft.text}>Clear</button>
        </div>
      </div>
      {draft.text.trim() && !prepared.ok && <div className="nso-error" role="alert">{prepared.error}</div>}

      <div className={`nso-tx-body${result ? ' nso-tx-body--split' : ''}`}>
        <textarea
          className="ns-textarea nso-tx-payload"
          aria-label="Transaction payload"
          placeholder={'Paste JSON or XML to apply to NSO, for example\n\n{"tailf-ncs:devices": {"device": [{"name": "r1", "description": "edge"}]}}\n\nor NSO\'s own export (show running-config | display xml / display json).'}
          value={draft.text}
          onChange={e => update({ text: e.target.value })}
          spellCheck={false}
          disabled={working}
        />
        {result && (
          <div className="nso-output-block nso-tx-result">
            <div className={`nso-output-title${result.ok ? '' : ' nso-output-title--error'}`}>
              {result.kind === 'dry-run' ? (result.ok ? 'Dry-run: nothing was changed' : 'Attention') : result.ok ? 'Committed' : 'Commit failed'}
              {result.signature !== '' && result.signature !== signature && ' (out of date: the payload changed since)'}
            </div>
            {result.note && <p className="form-hint nso-dryrun-note">{result.note}</p>}
            {result.devices?.map(d => (
              <section key={d.name} className="nso-dryrun-device" aria-label={`Dry-run for ${d.name}`}>
                <h5 className="nso-dryrun-device-name">{d.name}</h5>
                <NsoFormattedText text={d.data} />
              </section>
            ))}
            {result.text && <NsoFormattedText text={result.text} />}
          </div>
        )}
      </div>
    </div>
  )
}
