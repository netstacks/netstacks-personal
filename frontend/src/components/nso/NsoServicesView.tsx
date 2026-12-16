import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './nso.css'
import {
  getNsoModel, listNsoServicePoints, nsoModuleResolver, nsoRestconf, renderNsoOutput,
  type NsoDryRunFormat, type NsoServicePoint,
} from '../../api/nso'
import {
  buildEditRequest, buildFormModel, firstInstance, instancePath, jsonToValues, keypathWithKeys, missingMandatory,
  rowKeys, schemaActions, splitInstanceKeypath, type NsoEditRequest, type NsoField, type NsoValues,
} from '../../lib/nsoSchema'
import { getErrorMessage } from '../../api/errors'
import { confirmDialog } from '../ConfirmDialog'
import { showToast } from '../Toast'
import NsoSchemaForm from './NsoSchemaForm'
import { notifyNsoServicesChanged } from './nsoEvents'
import NsoActionRunner, { type NsoActionInfo } from './NsoActionRunner'
import NsoSplit from './NsoSplit'
import NsoCodeView from './NsoCodeView'
import NsoFormattedText from './NsoFormattedText'
import NsoModificationsView from './workspace/NsoModificationsView'
import { nsoDryRunDevices, type NsoDryRunDevice } from '../../lib/nsoFormat'
import { readNsoView, writeNsoView } from './nsoViewCache'

const PINNED_SERVICE_ACTIONS = ['check-sync', 're-deploy']
/** Shown as the Modifications tab rather than as an action button. */
const MODIFICATIONS_ACTION = 'get-modifications'

interface Editor {
  /** create = new list entry; replace = existing entry or a container. */
  mode: 'create' | 'replace'
  keys?: string[]
}

interface DryRun {
  /** The request this result belongs to, so a later edit invalidates it. */
  signature: string
  ok: boolean
  confirmed: boolean
  /** A sentence shown above the result. */
  note?: string
  text: string
  /** Per-device results (CLI text, XML or JSON each), when NSO returned them. */
  devices?: NsoDryRunDevice[]
}

interface Props {
  sourceId: string
  /** Open this service (keypath) or instance (keypath ending in `{keys}`) when `focusSeq` changes. */
  focusPath?: string
  focusSeq?: number
  /** With `focusPath` on a list: start an empty create form instead. */
  focusCreate?: boolean
  /** Hide the service list (the Explorer section has its own tree). */
  hideList?: boolean
  /** The NSO server's name, for confirmations. */
  sourceName?: string
}

const INSTANCE_FILTER_AT = 12

/**
 * Create and change service instances (or any other configuration NSO
 * models). The list of services, every form field and every action come from
 * the NSO server; nothing about a service is defined in NetStacks.
 */
export default function NsoServicesView({ sourceId, focusPath, focusSeq, focusCreate, hideList, sourceName }: Props) {
  const [points, setPoints] = useState<NsoServicePoint[]>([])
  const [pointsError, setPointsError] = useState<string | null>(null)
  const [pointsLoading, setPointsLoading] = useState(true)
  const [manualPath, setManualPath] = useState('')
  const [instanceQuery, setInstanceQuery] = useState('')
  const dryRunRef = useRef<HTMLDivElement>(null)
  const [path, setPath] = useState<string | null>(null)

  const [moduleOf, setModuleOf] = useState<((prefix: string) => string) | null>(null)
  const [form, setForm] = useState<NsoField | null>(null)
  const [actions, setActions] = useState<NsoActionInfo[]>([])
  const [instances, setInstances] = useState<string[][] | null>(null)
  const [modelLoading, setModelLoading] = useState(false)
  const [modelError, setModelError] = useState<string | null>(null)

  const [editor, setEditor] = useState<Editor | null>(null)
  const [values, setValues] = useState<NsoValues>({})
  /** Hand-edited payload; null while the payload follows the form. */
  const [jsonText, setJsonText] = useState<string | null>(null)
  const [tab, setTab] = useState<'form' | 'json' | 'mods'>('form')
  const [actionSlot, setActionSlot] = useState<HTMLDivElement | null>(null)
  const [format, setFormat] = useState<NsoDryRunFormat>('native')
  const [dryRun, setDryRun] = useState<DryRun | null>(null)
  const [busy, setBusy] = useState<'load' | 'dry-run' | 'commit' | 'delete' | null>(null)

  useEffect(() => {
    let cancelled = false
    setPath(null)
    setModuleOf(null)
    const cached = readNsoView<NsoServicePoint[]>(sourceId, 'servicePoints')
    if (cached) {
      setPoints(cached)
      setPointsError(null)
      setPointsLoading(false)
    } else {
      setPointsLoading(true)
      setPointsError(null)
      listNsoServicePoints(sourceId)
        .then(list => { if (!cancelled) { setPoints(list); writeNsoView(sourceId, 'servicePoints', list) } })
        .catch(err => { if (!cancelled) { setPoints([]); setPointsError(getErrorMessage(err, 'Could not read the service list from NSO')) } })
        .finally(() => { if (!cancelled) setPointsLoading(false) })
    }
    nsoModuleResolver(sourceId)
      .then(fn => { if (!cancelled) setModuleOf(() => fn) })
      .catch(() => { /* reported when a model is opened */ })
    return () => { cancelled = true }
  }, [sourceId])

  // A dry-run result lands below the form: bring it into view.
  useEffect(() => { if (dryRun) dryRunRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }) }, [dryRun])

  const resetEditor = () => {
    setEditor(null)
    setValues({})
    setJsonText(null)
    setDryRun(null)
    setTab('form')
  }

  const loadInstance = useCallback(async (model: NsoField, keypath: string, keys: string[] | undefined, resolve: (p: string) => string) => {
    setBusy('load')
    try {
      const res = await nsoRestconf(sourceId, { method: 'GET', path: `${instancePath(keypath, keys, resolve)}?content=config` })
      const entry = res.ok ? firstInstance(res.data) : null
      // A container that holds nothing yet answers 204/404: start empty.
      if (!res.ok && res.status !== 404 && res.status !== 204) throw new Error(res.error ?? `NSO returned HTTP ${res.status}`)
      setValues(entry ? jsonToValues(model.children ?? [], entry) : {})
      setJsonText(null)
      setDryRun(null)
      // Stepping through instances keeps the Modifications view open.
      setTab(t => (t === 'mods' ? 'mods' : 'form'))
      setEditor({ mode: 'replace', keys })
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not read the instance'), 'error')
    } finally {
      setBusy(null)
    }
  }, [sourceId])

  const openModel = useCallback(async (keypath: string, openKeys?: string[], create = false) => {
    setPath(keypath)
    resetEditor()
    setForm(null)
    setActions([])
    setInstances(null)
    setModelError(null)
    setModelLoading(true)
    try {
      const resolve = moduleOf ?? await nsoModuleResolver(sourceId)
      if (!moduleOf) setModuleOf(() => resolve)
      const { schema, instances: found } = await getNsoModel(sourceId, keypath, { withInstances: true })
      const model = buildFormModel(schema)
      if (!model) throw new Error('NSO returned no model for this path')
      setForm(model)
      setActions(schemaActions(schema))
      setInstances(model.kind === 'list' ? found ?? [] : null)
      // A container has exactly one instance: open it straight away.
      if (model.kind !== 'list') await loadInstance(model, keypath, undefined, resolve)
      else if (openKeys && openKeys.length > 0) await loadInstance(model, keypath, openKeys, resolve)
      else if (create) setEditor({ mode: 'create' })
    } catch (err) {
      setModelError(getErrorMessage(err, 'Could not read the model from NSO'))
    } finally {
      setModelLoading(false)
    }
  }, [sourceId, moduleOf, loadInstance])

  // Focus from outside (side panel, Explorer, links): open that service or instance.
  useEffect(() => {
    if (!focusPath) return
    const { base, keys } = splitInstanceKeypath(focusPath)
    void openModel(base, keys ?? undefined, focusCreate === true && !keys)
    // openModel changes identity as the resolver loads; only a new focus request should re-open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusPath, focusSeq, sourceId])

  const refreshInstances = async () => {
    if (!path || form?.kind !== 'list') return
    try {
      const { instances: found } = await getNsoModel(sourceId, path, { levels: 1, withInstances: true })
      setInstances(found ?? [])
    } catch { /* keep the current list */ }
  }

  const request = useMemo((): { req: NsoEditRequest | null; error: string | null } => {
    if (!form || !editor || !path || !moduleOf) return { req: null, error: null }
    const req = buildEditRequest(form, path, values, moduleOf, editor.mode, editor.keys)
    if (jsonText !== null) {
      try {
        const parsed: unknown = JSON.parse(jsonText)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { req: null, error: 'The payload must be a JSON object.' }
        req.body = parsed as Record<string, unknown>
      } catch (e) {
        return { req: null, error: `The payload is not valid JSON: ${(e as Error).message}` }
      }
    }
    return { req, error: null }
  }, [form, editor, path, moduleOf, values, jsonText])

  const signature = request.req ? JSON.stringify(request.req) : ''
  const payloadText = jsonText ?? (request.req?.body ? JSON.stringify(request.req.body, null, 2) : '')
  const missing = form && editor && jsonText === null ? missingMandatory(form.children ?? [], values) : []
  const instanceLabel = (keys: string[] | undefined) => (keys && keys.length ? keys.join(' ') : form?.name ?? 'instance')
  const freshDryRun = dryRun && dryRun.signature === signature ? dryRun : null

  const showForm = () => {
    if (jsonText !== null && form) {
      try {
        const entry = firstInstance(JSON.parse(jsonText))
        if (!entry) throw new Error('no instance in the payload')
        setValues(jsonToValues(form.children ?? [], entry))
        setJsonText(null)
      } catch {
        showToast('The payload is not valid JSON, so the form cannot show it. Fix it or discard your JSON edits.', 'warning')
        return
      }
    }
    setTab('form')
  }

  const runDryRun = async () => {
    if (!request.req) return
    setBusy('dry-run')
    try {
      const res = await nsoRestconf(sourceId, { ...request.req, dry_run: format })
      const empty = res.ok && res.dry_run_confirmed && renderNsoOutput(res).trim() === JSON.stringify(res.data, null, 2).trim()
      const devices = res.ok && res.dry_run_confirmed ? nsoDryRunDevices(res.data) : null
      setDryRun({
        signature,
        ok: res.ok,
        confirmed: res.dry_run_confirmed,
        note: res.ok && !res.dry_run_confirmed
          ? 'NSO accepted the request but did not return a dry-run result, so the change may already be applied. Check NSO before going on.'
          : empty && format === 'native'
            ? '(If this shows no device changes, try the "NSO diff" format: native output only covers CLI devices.)'
            : undefined,
        text: devices ? '' : renderNsoOutput(res),
        devices: devices ?? undefined,
      })
      if (res.ok && !res.dry_run_confirmed) void refreshInstances()
    } catch (err) {
      setDryRun({ signature, ok: false, confirmed: false, text: getErrorMessage(err, 'Dry-run failed') })
    } finally {
      setBusy(null)
    }
  }

  const commit = async () => {
    if (!request.req || !form || !editor) return
    const ok = await confirmDialog({
      title: `Commit to ${sourceName ?? 'NSO'}?`,
      body: (
        <>
          <pre className="nso-confirm-cmd">{editor.mode === 'create' ? `New ${form.name}` : `${path} ${instanceLabel(editor.keys)}`}</pre>
          <p>{freshDryRun?.ok && freshDryRun.confirmed
            ? 'NSO will apply this change and push the resulting configuration to the devices shown in the dry-run.'
            : 'You have not dry-run this exact payload. NSO will apply it and push the resulting configuration to the devices it touches.'}</p>
        </>
      ),
      confirmLabel: 'Commit',
      destructive: !(freshDryRun?.ok && freshDryRun.confirmed),
    })
    if (!ok) return
    setBusy('commit')
    try {
      const res = await nsoRestconf(sourceId, request.req)
      if (!res.ok) {
        setDryRun({ signature: '', ok: false, confirmed: false, text: `Commit failed: ${res.error ?? `HTTP ${res.status}`}` })
        showToast('NSO rejected the commit', 'error')
        return
      }
      showToast('Committed to NSO', 'success')
      notifyNsoServicesChanged()
      setDryRun(null)
      if (form.kind === 'list') {
        const keys = editor.keys ?? (jsonText === null ? rowKeys(form, values) : null)
        if (keys) setEditor({ mode: 'replace', keys })
        else resetEditor()
        await refreshInstances()
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Commit failed'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const remove = async () => {
    if (!form || !editor?.keys || !path || !moduleOf) return
    const target = instancePath(path, editor.keys, moduleOf)
    setBusy('delete')
    try {
      const preview = await nsoRestconf(sourceId, { method: 'DELETE', path: target, dry_run: format })
      if (!preview.ok) {
        setDryRun({ signature: '', ok: false, confirmed: false, text: `Delete dry-run failed: ${preview.error ?? `HTTP ${preview.status}`}` })
        return
      }
      if (!preview.dry_run_confirmed) {
        setDryRun({ signature: '', ok: false, confirmed: false, text: 'NSO did not return a dry-run result for the delete, so it may already have been applied. Check NSO.' })
        await refreshInstances()
        return
      }
      const devices = nsoDryRunDevices(preview.data)
      setDryRun({ signature: '', ok: true, confirmed: true, note: `Deleting ${instanceLabel(editor.keys)} would change:`, text: devices ? '' : renderNsoOutput(preview), devices: devices ?? undefined })
      const ok = await confirmDialog({
        title: `Delete ${instanceLabel(editor.keys)}?`,
        body: 'NSO will remove this instance and the device configuration it created. The dry-run behind this dialog shows what changes.',
        confirmLabel: 'Delete',
        destructive: true,
      })
      if (!ok) return
      const res = await nsoRestconf(sourceId, { method: 'DELETE', path: target })
      if (!res.ok) {
        showToast(`Delete failed: ${res.error ?? `HTTP ${res.status}`}`, 'error')
        return
      }
      showToast('Deleted from NSO', 'success')
      notifyNsoServicesChanged()
      resetEditor()
      await refreshInstances()
    } catch (err) {
      showToast(getErrorMessage(err, 'Delete failed'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const working = busy !== null
  const hasModifications = editor?.mode === 'replace' && actions.some(a => a.name === MODIFICATIONS_ACTION)
  const runnerActions = hasModifications ? actions.filter(a => a.name !== MODIFICATIONS_ACTION) : actions
  const instanceKeypath = path && editor?.keys?.length ? keypathWithKeys(path, editor.keys) : path
  return (
    <NsoSplit id="services" single={hideList}>
      <div className="nso-pane nso-pane--list nso-pane--fixed">
        <form className="nso-toolbar" onSubmit={e => { e.preventDefault(); if (manualPath.trim()) void openModel(manualPath.trim()) }}>
          <input className="ns-input" aria-label="Model path" title="Open any list or container in NSO, written as a keypath with YANG prefixes" placeholder="Open a model path, e.g. /ncs:devices/authgroups/group" value={manualPath} onChange={e => setManualPath(e.target.value)} spellCheck={false} />
          <button type="submit" className="ns-btn ns-btn--small" disabled={!manualPath.trim() || modelLoading}>Open</button>
        </form>
        <h4 className="nso-pane-title">Services on this NSO{points.length > 0 ? ` (${points.length})` : ''}</h4>
        {pointsLoading && <p className="form-hint">Reading the service list from NSO…</p>}
        {pointsError && <div className="nso-error" role="alert">{pointsError}</div>}
        {!pointsLoading && !pointsError && points.length === 0 && (
          <p className="form-hint">NSO reports no services. Load a service package in NSO, or open a model path above.</p>
        )}
        <div className="nso-pane-scroll">
          <ul className="nso-list">
            {points.map(p => (
              <li key={p.path}>
                <button className={`nso-list-item${p.path === path ? ' is-active' : ''}`} onClick={() => void openModel(p.path)} title={p.description ? `${p.path} — ${p.description}` : p.path}>
                  {p.path}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="nso-pane nso-pane--detail">
        {!path ? (
          <p className="form-hint">Choose a service. NetStacks reads its YANG model from NSO and builds the form from it.</p>
        ) : modelLoading ? (
          <p className="form-hint">Reading the model for {path}…</p>
        ) : modelError ? (
          <div className="nso-error" role="alert">{modelError}</div>
        ) : form && (
          <>
            <h4 className="nso-detail-title">{path}</h4>
            {form.description && <p className="form-hint">{form.description}</p>}

            {form.kind === 'list' && (
              <div className="nso-instances">
                <div className="nso-actions-bar">
                  <span className="nso-pane-title">Instances ({instances?.length ?? 0})</span>
                  <button className="ns-btn ns-btn--small" onClick={() => { resetEditor(); setEditor({ mode: 'create' }) }} disabled={working}>+ New instance</button>
                  <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => void refreshInstances()} disabled={working}>Refresh</button>
                </div>
                {(instances ?? []).length > INSTANCE_FILTER_AT && (
                  <input className="ns-input nso-instance-filter" type="search" aria-label="Filter instances" placeholder={`Filter ${instances?.length} instances`} value={instanceQuery} onChange={e => setInstanceQuery(e.target.value)} />
                )}
                {(instances ?? []).length > 0 && (
                  <ul className="nso-chips nso-chips--instances">
                    {(instances ?? []).filter(keys => !instanceQuery.trim() || keys.join(' ').toLowerCase().includes(instanceQuery.trim().toLowerCase())).map(keys => {
                      const isOpen = editor?.mode === 'replace' && editor.keys?.join('\n') === keys.join('\n')
                      return (
                        <li key={keys.join('\n')}>
                          <button className={`nso-chip${isOpen ? ' is-active' : ''}`} onClick={() => moduleOf && void loadInstance(form, path, keys, moduleOf)} disabled={working}>
                            {keys.join(' ')}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )}

            {busy === 'load' && <p className="form-hint">Reading the instance…</p>}

            {editor && (
              <div className="nso-editor" data-testid={editor.mode === 'create' ? 'nso-editor-create' : 'nso-editor'}>
                <div className="nso-instance-head">
                  <div className="nso-editor-toolbar">
                    <strong>{editor.mode === 'create' ? `New ${form.name}` : instanceLabel(editor.keys)}</strong>
                    <div className="nso-tabs" role="tablist" aria-label="Instance view">
                      <button role="tab" aria-selected={tab === 'form'} className={`nso-tab${tab === 'form' ? ' is-active' : ''}`} onClick={showForm}>Form</button>
                      <button role="tab" aria-selected={tab === 'json'} className={`nso-tab${tab === 'json' ? ' is-active' : ''}`} onClick={() => setTab('json')}>Payload (JSON)</button>
                      {hasModifications && (
                        <button role="tab" aria-selected={tab === 'mods'} className={`nso-tab${tab === 'mods' ? ' is-active' : ''}`} onClick={() => setTab('mods')} title="What this service wrote to the devices (get-modifications)">Modifications</button>
                      )}
                    </div>
                    <span className="nso-toolbar-spacer" />
                    {form.kind === 'list' && (
                      <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={resetEditor} disabled={working}>Close</button>
                    )}
                  </div>
                  <div className="nso-editor-commands">
                    <div className="nso-editor-group" role="toolbar" aria-label="Change">
                      <span className="nso-editor-group-label">Change</span>
                      <select className="ns-select nso-actions-menu" aria-label="Dry-run format" value={format} onChange={e => setFormat(e.target.value as NsoDryRunFormat)} disabled={working}>
                        <option value="native">Device commands</option>
                        <option value="cli">NSO diff</option>
                        <option value="xml">XML</option>
                      </select>
                      <button className="ns-btn ns-btn--small" onClick={() => void runDryRun()} disabled={working || !request.req || missing.length > 0}>
                        {busy === 'dry-run' ? 'Running dry-run…' : 'Dry-run'}
                      </button>
                      <button className="ns-btn ns-btn--small ns-btn--primary" onClick={() => void commit()} disabled={working || !request.req || missing.length > 0}>
                        {busy === 'commit' ? 'Committing…' : 'Commit'}
                      </button>
                      {form.kind === 'list' && editor.mode === 'replace' && (
                        <button className="ns-btn ns-btn--small ns-btn--ghost ns-btn--danger" onClick={() => void remove()} disabled={working}>
                          {busy === 'delete' ? 'Checking…' : 'Delete…'}
                        </button>
                      )}
                    </div>
                    {editor.mode === 'replace' && runnerActions.length > 0 && (
                      <div className="nso-editor-group" role="toolbar" aria-label="Instance actions">
                        <span className="nso-editor-group-label">Actions</span>
                        <NsoActionRunner
                          key={(editor.keys ?? []).join('\n')}
                          sourceId={sourceId}
                          baseKeypath={instanceKeypath ?? path}
                          targetLabel={instanceLabel(editor.keys)}
                          actions={runnerActions}
                          pinned={PINNED_SERVICE_ACTIONS}
                          outputSlot={actionSlot}
                        />
                      </div>
                    )}
                  </div>
                </div>
                <div ref={setActionSlot} className="nso-editor-action-output" />

                {request.error && <div className="nso-error" role="alert">{request.error}</div>}
                {missing.length > 0 && <p className="form-hint form-hint-warning">Required: {missing.join(', ')}</p>}
                {dryRun && (
                  <div className="nso-output-block" ref={dryRunRef}>
                    <div className={`nso-output-title${dryRun.ok && dryRun.confirmed ? '' : ' nso-output-title--error'}`}>
                      {dryRun.ok && dryRun.confirmed ? 'Dry-run: nothing was changed' : 'Attention'}
                      {dryRun.signature !== '' && dryRun.signature !== signature && ' (out of date: the payload changed since)'}
                    </div>
                    {dryRun.note && <p className="form-hint nso-dryrun-note">{dryRun.note}</p>}
                    {dryRun.devices?.map(d => (
                      <section key={d.name} className="nso-dryrun-device" aria-label={`Dry-run for ${d.name}`}>
                        <h5 className="nso-dryrun-device-name">{d.name}</h5>
                        <NsoFormattedText text={d.data} />
                      </section>
                    ))}
                    {dryRun.text && <NsoFormattedText text={dryRun.text} />}
                  </div>
                )}
                {tab === 'mods' && hasModifications && instanceKeypath ? (
                  <NsoModificationsView key={instanceKeypath} sourceId={sourceId} baseKeypath={instanceKeypath} moduleOf={moduleOf ?? undefined} />
                ) : tab === 'form' ? (
                  <NsoSchemaForm
                    sourceId={sourceId}
                    fields={form.children ?? []}
                    values={values}
                    onChange={next => { setValues(next) }}
                    disabled={working}
                    lockKeys={editor.mode === 'replace'}
                  />
                ) : (
                  <div className="form-group">
                    <label htmlFor="nso-payload">
                      {request.req ? `${request.req.method} /restconf${request.req.path}` : 'Payload'}
                    </label>
                    <div className="nso-actions-bar">
                      <p className="form-hint">
                        {jsonText === null
                          ? 'This is what the form sends. Edit it here to send something the form cannot express.'
                          : 'You edited the payload by hand; it is sent as written.'}
                      </p>
                      {jsonText === null ? (
                        <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => setJsonText(payloadText)} disabled={working || !request.req}>Edit JSON</button>
                      ) : (
                        <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => setJsonText(null)} disabled={working}>Discard JSON edits</button>
                      )}
                    </div>
                    {jsonText === null ? (
                      <NsoCodeView value={payloadText} language="json" path={`nso://${sourceId}/payload/${path ?? 'new'}`} lines={Math.max(payloadText.split('\n').length, 12)} />
                    ) : (
                      <textarea
                        id="nso-payload"
                        className="ns-textarea nso-payload"
                        value={payloadText}
                        onChange={e => setJsonText(e.target.value)}
                        spellCheck={false}
                        disabled={working}
                      />
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </NsoSplit>
  )
}
