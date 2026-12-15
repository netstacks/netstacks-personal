import { useEffect, useMemo, useRef, useState } from 'react'
import { getNsoModel, nsoRestconf, runNsoAction, type NsoDevice } from '../../../api/nso'
import { execInput, type NsoActionRef, type NsoStateNode } from '../../../lib/nsoDevice'
import { buildFormModel, keypathToRestconf, valuesToJson, type NsoField, type NsoValues } from '../../../lib/nsoSchema'
import { checkDeviceCommand } from '../../../lib/readOnlyFilter'
import { getErrorMessage } from '../../../api/errors'
import { confirmDialog } from '../../ConfirmDialog'
import NsoSchemaForm from '../NsoSchemaForm'
import NsoOutputView, { type NsoOutputResult } from './NsoOutputView'
import type { NsoDeviceModel } from './useNsoDeviceModel'

interface Props {
  sourceId: string
  device: NsoDevice
  model: NsoDeviceModel
}

interface Block { id: number; command: string; action: string; at: Date; result: NsoOutputResult | null }

// Command history per device, kept for the life of the window.
const history = new Map<string, string[]>()
let blockSeq = 0

const failed = (err: unknown): NsoOutputResult => ({ ok: false, status: 0, data: null, error: getErrorMessage(err, 'NSO request failed') })

/** Exec console (live-status commands the NED offers) and the live state browser. */
export default function NsoLivePanel({ sourceId, device, model }: Props) {
  const caps = model.caps
  const moduleOf = model.moduleOf ?? ((p: string) => p)
  const exec = useMemo(() => caps?.execActions ?? [], [caps])
  const preferred = exec.find(a => a.name === 'any' && a.allowed) ?? exec.find(a => a.allowed) ?? null
  const [actionKp, setActionKp] = useState<string>(preferred?.keypath ?? '')
  const action: NsoActionRef | null = exec.find(a => a.keypath === actionKp) ?? preferred
  const [command, setCommand] = useState('')
  const [histPos, setHistPos] = useState<number | null>(null)
  const [blocks, setBlocks] = useState<Block[]>([])
  const [running, setRunning] = useState(false)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [optionFields, setOptionFields] = useState<{ keypath: string; fields: NsoField[]; prefix: string } | null>(null)
  const [optionValues, setOptionValues] = useState<NsoValues>({})
  const [optionsError, setOptionsError] = useState<string | null>(null)
  const [state, setState] = useState<{ node: NsoStateNode; result: NsoOutputResult | null } | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => { scrollRef.current?.scrollTo?.({ top: 0 }) }, [blocks])

  // The other inputs of the chosen action, read when Options is opened.
  useEffect(() => {
    if (!optionsOpen || !action || optionFields?.keypath === action.keypath) return
    let cancelled = false
    setOptionsError(null)
    getNsoModel(sourceId, action.keypath, { levels: 3 })
      .then(({ schema }) => {
        if (cancelled) return
        const form = buildFormModel(schema)
        setOptionFields({ keypath: action.keypath, prefix: form?.prefix ?? '', fields: (form?.children ?? []).filter(f => f.name !== action.commandField) })
        setOptionValues({})
      })
      .catch(err => { if (!cancelled) setOptionsError(getErrorMessage(err, 'Could not read the options')) })
    return () => { cancelled = true }
  }, [optionsOpen, action, optionFields, sourceId])

  const runCommand = async (again?: string) => {
    const cmd = (again ?? command).trim()
    if (!cmd || !action || running) return
    const verdict = checkDeviceCommand(cmd)
    if (!verdict.allowed) {
      const ok = await confirmDialog({
        title: 'Run this command on the device?',
        body: (
          <>
            <p>On <strong>{device.name}</strong>:</p>
            <pre className="nso-confirm-cmd">{cmd}</pre>
            <p>This is not a read-only command ({verdict.reason}). NSO sends it to the device as typed.</p>
          </>
        ),
        confirmLabel: 'Run',
        destructive: true,
      })
      if (!ok) return
    }
    const list = history.get(device.name) ?? []
    history.set(device.name, [...list.filter(c => c !== cmd), cmd].slice(-100))
    setHistPos(null)
    if (again === undefined) setCommand('')
    const id = ++blockSeq
    setBlocks(prev => [...prev, { id, command: cmd, action: action.label, at: new Date(), result: null }])
    setRunning(true)
    let result: NsoOutputResult
    try {
      const options = optionFields && optionFields.keypath === action.keypath
        ? valuesToJson(optionFields.fields, optionValues, optionFields.prefix, moduleOf)
        : undefined
      const res = await runNsoAction(sourceId, action.keypath, execInput(action, cmd, options), moduleOf)
      result = { ok: res.ok, status: res.status, data: res.data, error: res.error }
    } catch (err) {
      result = failed(err)
    }
    setBlocks(prev => prev.map(b => (b.id === id ? { ...b, result } : b)))
    setRunning(false)
  }

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const list = history.get(device.name) ?? []
    if (e.key === 'Enter') {
      e.preventDefault()
      void runCommand()
    } else if (e.key === 'ArrowUp' && list.length > 0) {
      e.preventDefault()
      const pos = histPos === null ? list.length - 1 : Math.max(0, histPos - 1)
      setHistPos(pos)
      setCommand(list[pos])
    } else if (e.key === 'ArrowDown' && histPos !== null) {
      e.preventDefault()
      const pos = histPos + 1
      if (pos >= list.length) { setHistPos(null); setCommand('') } else { setHistPos(pos); setCommand(list[pos]) }
    }
  }

  const readState = async (node: NsoStateNode) => {
    setState({ node, result: null })
    let result: NsoOutputResult
    try {
      const res = await nsoRestconf(sourceId, { method: 'GET', path: `/data${keypathToRestconf(node.keypath, moduleOf)}?depth=3` })
      result = { ok: res.ok, status: res.status, data: res.status === 204 ? null : res.data, error: res.error }
    } catch (err) {
      result = failed(err)
    }
    setState(s => (s && s.node.keypath === node.keypath ? { node, result } : s))
  }

  return (
    <div className="nso-live">
      {exec.length > 0 && (
        <section className="nso-live-console" aria-label="Live commands">
          <div className="nso-live-input">
            <select className="ns-select nso-toolbar-select" aria-label="Live action" value={action?.keypath ?? ''} onChange={e => { setActionKp(e.target.value); setOptionFields(null) }}>
              {exec.map(a => (
                <option key={a.keypath} value={a.keypath} disabled={!a.allowed} title={a.allowed ? a.description : 'Not allowed by NSO'}>
                  {a.label}{a.allowed ? '' : ' (not allowed)'}
                </option>
              ))}
            </select>
            <input
              className="ns-input nso-live-command"
              aria-label="Command"
              placeholder="Command, e.g. show version — Enter to run, ↑ for history"
              value={command}
              onChange={e => { setCommand(e.target.value); setHistPos(null) }}
              onKeyDown={onKey}
              spellCheck={false}
              autoComplete="off"
            />
            <button className="ns-btn ns-btn--small ns-btn--primary" onClick={() => void runCommand()} disabled={!command.trim() || !action || running}>Run</button>
            <button className="ns-btn ns-btn--small ns-btn--ghost" aria-expanded={optionsOpen} onClick={() => setOptionsOpen(o => !o)}>Options</button>
          </div>
          {optionsOpen && (
            <div className="nso-live-options">
              {optionsError ? <div className="nso-error">{optionsError}</div>
                : !optionFields ? <p className="form-hint">Reading the options…</p>
                  : optionFields.fields.length === 0 ? <p className="form-hint">This action has no other inputs.</p>
                    : <NsoSchemaForm sourceId={sourceId} fields={optionFields.fields} values={optionValues} onChange={setOptionValues} />}
            </div>
          )}
          <div className="nso-live-scroll" ref={scrollRef}>
            {blocks.length === 0 && <p className="form-hint">Commands run on {device.name} through NSO ({action?.label ?? 'exec'}). Read-only commands run straight away; anything else asks first.</p>}
            {[...blocks].reverse().map(b => (
              <div key={b.id} className="nso-live-block">
                <div className="nso-live-block-head">
                  <span className="nso-live-cmd">{b.command}</span>
                  <span className="nso-live-block-actions">
                    <span className="nso-pick-meta">{b.action} · {b.at.toLocaleTimeString()}</span>
                    <button className="ns-btn ns-btn--small ns-btn--ghost" aria-label={`Run ${b.command} again`} title="Run again" disabled={running} onClick={() => void runCommand(b.command)}>↻</button>
                  </span>
                </div>
                <NsoOutputView result={b.result} loading={b.result === null} />
              </div>
            ))}
          </div>
        </section>
      )}

      {caps && caps.stateNodes.length > 0 && (
        <section className="nso-live-state" aria-label="Live state">
          <h5 className="nso-pane-title">Live state from the device</h5>
          <div className="nso-chips">
            {caps.stateNodes.map(n => (
              <button key={n.keypath} className={`nso-chip${state?.node.keypath === n.keypath ? ' is-active' : ''}`} onClick={() => void readState(n)} title={n.keypath}>
                {n.label}
              </button>
            ))}
          </div>
          {state && <NsoOutputView result={state.result} loading={state.result === null} />}
        </section>
      )}
    </div>
  )
}
