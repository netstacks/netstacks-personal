import { useMemo, useRef, useState } from 'react'
import { getNsoModel, runNsoAction, type NsoDevice } from '../../../api/nso'
import type { NsoActionRef } from '../../../lib/nsoDevice'
import { buildFormModel, missingMandatory, valuesToJson, type NsoField, type NsoValues } from '../../../lib/nsoSchema'
import { getErrorMessage } from '../../../api/errors'
import { confirmDialog } from '../../ConfirmDialog'
import NsoSchemaForm from '../NsoSchemaForm'
import { READ_ONLY_ACTIONS } from '../NsoActionRunner'
import NsoOutputView, { type NsoOutputResult } from './NsoOutputView'
import type { NsoDeviceModel } from './useNsoDeviceModel'
import NsoSplit from '../NsoSplit'

interface Props {
  sourceId: string
  device: NsoDevice
  model: NsoDeviceModel
}

type FormState = { loading: true } | { loading: false; form: NsoField | null; error: string | null }

const GROUPS: { key: 'deviceActions' | 'liveActions' | 'rpcs'; title: string }[] = [
  { key: 'deviceActions', title: 'Device actions' },
  { key: 'liveActions', title: 'Live actions' },
  { key: 'rpcs', title: 'NED RPCs' },
]

/** Every action NSO and the device's NED offer: NSO's device actions, live-status actions and NED RPCs. */
export default function NsoActionsPanel({ sourceId, device, model }: Props) {
  const caps = model.caps
  const moduleOf = model.moduleOf ?? ((p: string) => p)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<NsoActionRef | null>(null)
  const [forms, setForms] = useState<Map<string, FormState>>(new Map())
  const [values, setValues] = useState<NsoValues>({})
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<{ keypath: string; result: NsoOutputResult | null } | null>(null)
  const requested = useRef(new Set<string>())

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    return GROUPS.map(g => ({
      ...g,
      items: (caps?.[g.key] ?? []).filter(a => !q || a.label.toLowerCase().includes(q) || a.description.toLowerCase().includes(q)),
    })).filter(g => (caps?.[g.key] ?? []).length > 0)
  }, [caps, query])

  // An action's input model is read when it is first chosen (RPC lists are
  // read without their inputs; there can be hundreds).
  const choose = (a: NsoActionRef) => {
    setSelected(a)
    setValues({})
    setResult(null)
    if (requested.current.has(a.keypath)) return
    requested.current.add(a.keypath)
    setForms(prev => new Map(prev).set(a.keypath, { loading: true }))
    getNsoModel(sourceId, a.keypath, { levels: 3 })
      .then(({ schema }) => {
        const form = buildFormModel(schema)
        setForms(prev => new Map(prev).set(a.keypath, { loading: false, form: form && (form.children ?? []).length > 0 ? form : null, error: null }))
      })
      .catch(err => setForms(prev => new Map(prev).set(a.keypath, { loading: false, form: null, error: getErrorMessage(err, 'Could not read the inputs') })))
  }

  const formState = selected ? forms.get(selected.keypath) : undefined
  const form = formState && !formState.loading ? formState.form : null
  const missing = form ? missingMandatory(form.children ?? [], values) : []

  const run = async () => {
    if (!selected) return
    const readOnly = selected.group === 'device' && READ_ONLY_ACTIONS.has(selected.name)
    if (!readOnly) {
      const ok = await confirmDialog({
        title: `Run ${selected.label}?`,
        body: `NSO will run "${selected.label}" on ${device.name}. This can change NSO's data or the device.`,
        confirmLabel: 'Run',
      })
      if (!ok) return
    }
    const target = selected
    setRunning(true)
    setResult({ keypath: target.keypath, result: null })
    let out: NsoOutputResult
    try {
      const input = form ? valuesToJson(form.children ?? [], values, form.prefix, moduleOf) : undefined
      const res = await runNsoAction(sourceId, target.keypath, input, moduleOf)
      out = { ok: res.ok, status: res.status, data: res.data, error: res.error }
    } catch (err) {
      out = { ok: false, status: 0, data: null, error: getErrorMessage(err, 'Action failed') }
    }
    setResult(r => (r && r.keypath === target.keypath ? { keypath: target.keypath, result: out } : r))
    setRunning(false)
  }

  if (!caps) return null
  return (
    <NsoSplit id="actions" defaultWidth={260} minWidth={180} minSecond={300} className="nso-split--actions">
      <div className="nso-pane nso-pane--list nso-pane--fixed">
        <input className="ns-input" type="search" aria-label="Filter actions" placeholder="Filter actions and RPCs" value={query} onChange={e => setQuery(e.target.value)} />
        <div className="nso-pane-scroll">
        {groups.map(g => (
          <div key={g.key} role="group" aria-label={g.title} className="nso-device-group">
            <div className="nso-device-group-head">{g.title} <span className="nso-device-group-count">{g.items.length}</span></div>
            {g.items.map(a => (
              <button
                key={a.keypath}
                className={`nso-action-item${selected?.keypath === a.keypath ? ' is-active' : ''}`}
                onClick={() => choose(a)}
                disabled={!a.allowed}
                title={a.allowed ? a.description || a.keypath : 'Not allowed by NSO'}
              >{a.label}</button>
            ))}
            {g.items.length === 0 && <p className="form-hint nso-tree-note">No match.</p>}
          </div>
        ))}
        </div>
      </div>
      <div className="nso-pane nso-pane--detail">
        {!selected ? (
          <p className="form-hint">Choose an action or RPC. Its inputs come from the YANG model NSO has for this device.</p>
        ) : (
          <>
            <h4 className="nso-detail-title">{selected.label}</h4>
            {selected.description && <p className="form-hint">{selected.description}</p>}
            {!formState || formState.loading ? <p className="form-hint">Reading its inputs…</p> : (
              <>
                <div className="nso-actions-bar nso-actions-bar--sticky">
                  <button className="ns-btn ns-btn--small ns-btn--primary" onClick={() => void run()} disabled={running || missing.length > 0}>Run</button>
                  {missing.length > 0 && <span className="form-hint form-hint-warning">Required: {missing.join(', ')}</span>}
                </div>
                {formState.error && <p className="form-hint form-hint-warning">{formState.error}. It can still run without inputs.</p>}
                {form && <NsoSchemaForm sourceId={sourceId} fields={form.children ?? []} values={values} onChange={setValues} disabled={running} />}
              </>
            )}
            {result && result.keypath === selected.keypath && <NsoOutputView result={result.result} loading={result.result === null} />}
          </>
        )}
      </div>
    </NsoSplit>
  )
}
