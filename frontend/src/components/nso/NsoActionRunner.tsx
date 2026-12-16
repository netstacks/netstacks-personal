import { useState } from 'react'
import { createPortal } from 'react-dom'
import './nso.css'
import { getNsoModel, nsoModuleResolver, runNsoAction } from '../../api/nso'
import { buildFormModel, valuesToJson, missingMandatory, type NsoField, type NsoValues } from '../../lib/nsoSchema'
import { confirmDialog } from '../ConfirmDialog'
import { getErrorMessage } from '../../api/errors'
import NsoSchemaForm from './NsoSchemaForm'
import NsoOutputView, { type NsoOutputResult } from './workspace/NsoOutputView'

export interface NsoActionInfo {
  name: string
  description: string
  /** False when NSO's access rules do not let this user run it. */
  allowed?: boolean
}

/**
 * Actions that only read or compare. Everything else NSO offers asks for
 * confirmation first, because an action can change NSO or the device.
 */
export const READ_ONLY_ACTIONS: ReadonlySet<string> = new Set([
  'check-sync', 'deep-check-sync', 'compare-config', 'connect', 'ping', 'check-yang-modules', 'get-modifications',
])

interface Props {
  sourceId: string
  /** Keypath of the device or service instance the actions belong to. */
  baseKeypath: string
  /** What the actions act on, for the confirmation text. */
  targetLabel: string
  /** Actions NSO's model declares at `baseKeypath`. */
  actions: NsoActionInfo[]
  /** Action names to offer as buttons (when NSO has them); the rest go in the menu. */
  pinned?: string[]
  /** Called after an action that may have changed data. */
  onChanged?: () => void
  /** YANG prefix → RESTCONF module name (needed for NED modules); NSO's global map when omitted. */
  moduleOf?: (prefix: string) => string
  /** Render the input form and the result here (e.g. under a toolbar) instead of under the buttons. */
  outputSlot?: HTMLElement | null
}

/** Runs the YANG actions NSO's model declares on a node, with a generated input form when one takes parameters. */
export default function NsoActionRunner({ sourceId, baseKeypath, targetLabel, actions, pinned = [], onChanged, moduleOf: moduleOfProp, outputSlot }: Props) {
  const [busy, setBusy] = useState<string | null>(null)
  const [pending, setPending] = useState<{ name: string; form: NsoField; values: NsoValues } | null>(null)
  const [output, setOutput] = useState<{ action: string; result: NsoOutputResult } | null>(null)
  const [menuChoice, setMenuChoice] = useState('')

  const pinnedActions = pinned.map(n => actions.find(a => a.name === n)).filter((a): a is NsoActionInfo => !!a)
  const others = actions.filter(a => !pinned.includes(a.name))

  const execute = async (name: string, form: NsoField | null, values: NsoValues) => {
    if (!READ_ONLY_ACTIONS.has(name)) {
      const ok = await confirmDialog({
        title: `Run ${name}?`,
        body: `NSO will run "${name}" on ${targetLabel}. This can change NSO's data or the device.`,
        confirmLabel: 'Run',
      })
      if (!ok) return
    }
    setBusy(name)
    try {
      const moduleOf = moduleOfProp ?? await nsoModuleResolver(sourceId)
      const input = form ? valuesToJson(form.children ?? [], values, form.prefix, moduleOf) : undefined
      const res = await runNsoAction(sourceId, `${baseKeypath}/${name}`, input, moduleOf)
      setOutput({ action: name, result: { ok: res.ok, status: res.status, data: res.data, error: res.error } })
      setPending(null)
      if (res.ok && !READ_ONLY_ACTIONS.has(name)) onChanged?.()
    } catch (err) {
      setOutput({ action: name, result: { ok: false, status: 0, data: null, error: getErrorMessage(err, 'Action failed') } })
    } finally {
      setBusy(null)
    }
  }

  const start = async (name: string) => {
    setOutput(null)
    setPending(null)
    setBusy(name)
    let form: NsoField | null = null
    try {
      const { schema } = await getNsoModel(sourceId, `${baseKeypath}/${name}`)
      form = buildFormModel(schema)
    } catch {
      // No readable input model: run it without parameters.
    } finally {
      setBusy(null)
    }
    if (form && (form.children ?? []).length > 0) setPending({ name, form, values: {} })
    else await execute(name, null, {})
  }

  if (actions.length === 0) return null
  const missing = pending ? missingMandatory(pending.form.children ?? [], pending.values) : []
  const details = (
    <>
      {menuChoice && others.find(a => a.name === menuChoice)?.description && (
        <p className="form-hint">{others.find(a => a.name === menuChoice)?.description}</p>
      )}
      {pending && (
        <div className="nso-actions-input">
          <h4>{pending.name}: parameters</h4>
          <div className="nso-actions-bar">
            <button className="ns-btn ns-btn--small ns-btn--primary" onClick={() => void execute(pending.name, pending.form, pending.values)} disabled={busy !== null || missing.length > 0}>
              {busy === pending.name ? 'Running…' : `Run ${pending.name}`}
            </button>
            <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => setPending(null)} disabled={busy !== null}>Cancel</button>
            {missing.length > 0 && <span className="form-hint form-hint-warning">Required: {missing.join(', ')}</span>}
          </div>
          <NsoSchemaForm sourceId={sourceId} fields={pending.form.children ?? []} values={pending.values} onChange={values => setPending({ ...pending, values })} disabled={busy !== null} />
        </div>
      )}
      {output && (
        <div className="nso-output-block">
          <div className={`nso-output-title${output.result.ok ? '' : ' nso-output-title--error'}`}>{output.action}{output.result.ok ? '' : ' failed'}</div>
          <NsoOutputView result={output.result} />
        </div>
      )}
    </>
  )
  return (
    <div className="nso-actions">
      <div className="nso-actions-bar">
        {pinnedActions.map(a => (
          <button key={a.name} className="ns-btn ns-btn--small" title={a.allowed === false ? 'Not allowed by NSO' : a.description || undefined} onClick={() => void start(a.name)} disabled={busy !== null || a.allowed === false}>
            {busy === a.name ? `${a.name}…` : a.name}
          </button>
        ))}
        {others.length > 0 && (
          <>
            <select className="ns-select nso-actions-menu" aria-label="More NSO actions" value={menuChoice} onChange={e => setMenuChoice(e.target.value)} disabled={busy !== null}>
              <option value="">More actions…</option>
              {others.map(a => <option key={a.name} value={a.name} disabled={a.allowed === false}>{a.name}{a.allowed === false ? ' (not allowed)' : ''}</option>)}
            </select>
            <button className="ns-btn ns-btn--small" onClick={() => void start(menuChoice)} disabled={busy !== null || menuChoice === ''}>
              {busy !== null && busy === menuChoice ? 'Running…' : 'Run'}
            </button>
          </>
        )}
      </div>
      {outputSlot ? createPortal(details, outputSlot) : details}
    </div>
  )
}
