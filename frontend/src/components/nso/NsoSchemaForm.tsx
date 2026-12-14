import { useId, useState } from 'react'
import type { NsoField, NsoValue, NsoValues } from '../../lib/nsoSchema'
import { getNsoLeafrefValues } from '../../api/nso'

interface FormProps {
  sourceId: string
  fields: NsoField[]
  values: NsoValues
  onChange: (values: NsoValues) => void
  disabled?: boolean
  /** Key leaves cannot change once an entry exists. */
  lockKeys?: boolean
}

function asGroup(v: NsoValue): NsoValues {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as NsoValues) : {}
}

/** A form generated from NSO's YANG model: one control per config node. */
export default function NsoSchemaForm({ sourceId, fields, values, onChange, disabled, lockKeys }: FormProps) {
  const set = (name: string, v: NsoValue) => {
    const next = { ...values }
    if (v === undefined) delete next[name]
    else next[name] = v
    onChange(next)
  }
  if (fields.length === 0) return <p className="form-hint">This model has no configurable fields.</p>
  return (
    <div className="nso-form">
      {fields.map(field => (
        <FieldControl
          key={`${field.kind}:${field.name}`}
          sourceId={sourceId}
          field={field}
          value={values[field.name]}
          siblings={values}
          onChange={v => set(field.name, v)}
          onSiblings={onChange}
          disabled={disabled}
          lockKeys={lockKeys}
        />
      ))}
    </div>
  )
}

interface FieldProps {
  sourceId: string
  field: NsoField
  value: NsoValue
  siblings: NsoValues
  onChange: (v: NsoValue) => void
  onSiblings: (values: NsoValues) => void
  disabled?: boolean
  lockKeys?: boolean
}

function FieldLabel({ field, htmlFor }: { field: NsoField; htmlFor?: string }) {
  const required = field.isKey || (field.mandatory && field.default === undefined)
  return (
    <label htmlFor={htmlFor}>
      {field.name}
      {field.isKey && <span className="nso-form-tag">key</span>}
      {required && !field.isKey && <span className="nso-form-tag nso-form-tag--required">required</span>}
      {field.units && <span className="nso-form-units"> ({field.units})</span>}
    </label>
  )
}

function FieldControl({ sourceId, field, value, onChange, disabled, lockKeys }: FieldProps) {
  const id = useId()
  switch (field.kind) {
    case 'leaf':
      return (
        <div className="form-group">
          <FieldLabel field={field} htmlFor={id} />
          <LeafInput id={id} sourceId={sourceId} field={field} value={value} onChange={onChange} disabled={disabled || (lockKeys && field.isKey)} />
          {field.description && <p className="form-hint">{field.description}</p>}
        </div>
      )
    case 'leaf-list': {
      const items = Array.isArray(value) ? (value as string[]) : []
      return (
        <div className="form-group">
          <FieldLabel field={field} htmlFor={id} />
          <textarea
            id={id}
            className="ns-textarea nso-form-leaflist"
            rows={Math.min(6, Math.max(2, items.length + 1))}
            value={items.join('\n')}
            placeholder={field.enumValues?.length ? `One per line: ${field.enumValues.join(', ')}` : 'One value per line'}
            onChange={e => {
              const next = e.target.value.split('\n')
              onChange(next.some(s => s !== '') ? next : undefined)
            }}
            onBlur={() => {
              const cleaned = items.map(s => s.trim()).filter(Boolean)
              onChange(cleaned.length ? cleaned : undefined)
            }}
            disabled={disabled}
            spellCheck={false}
          />
          {field.description && <p className="form-hint">{field.description}</p>}
        </div>
      )
    }
    case 'container':
      return <ContainerControl sourceId={sourceId} field={field} value={value} onChange={onChange} disabled={disabled} />
    case 'list':
      return <ListControl sourceId={sourceId} field={field} value={value} onChange={onChange} disabled={disabled} />
    case 'choice':
      return <ChoiceControl sourceId={sourceId} field={field} value={value} onChange={onChange} disabled={disabled} />
  }
}

interface LeafProps {
  id: string
  sourceId: string
  field: NsoField
  value: NsoValue
  onChange: (v: NsoValue) => void
  disabled?: boolean
}

function LeafInput({ id, sourceId, field, value, onChange, disabled }: LeafProps) {
  const [suggestions, setSuggestions] = useState<string[]>([])
  const listId = `${id}-values`
  if (field.input === 'empty') {
    return (
      <label className="nso-form-check">
        <input id={id} type="checkbox" checked={value === true} onChange={e => onChange(e.target.checked ? true : undefined)} disabled={disabled} />
        <span>Set</span>
      </label>
    )
  }
  if (field.input === 'boolean') {
    const current = value === true || value === 'true' ? 'true' : value === false || value === 'false' ? 'false' : ''
    return (
      <select id={id} className="ns-select" value={current} onChange={e => onChange(e.target.value === '' ? undefined : e.target.value === 'true')} disabled={disabled}>
        <option value="">{field.default !== undefined ? `Default (${field.default})` : 'Not set'}</option>
        <option value="true">true</option>
        <option value="false">false</option>
      </select>
    )
  }
  const text = typeof value === 'string' ? value : ''
  if (field.input === 'enum') {
    const options = field.enumValues ?? []
    return (
      <select id={id} className="ns-select" value={text} onChange={e => onChange(e.target.value || undefined)} disabled={disabled}>
        <option value="">{field.default !== undefined ? `Default (${field.default})` : 'Not set'}</option>
        {text !== '' && !options.includes(text) && <option value={text}>{text}</option>}
        {options.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    )
  }
  const loadSuggestions = () => {
    if (field.leafrefTarget && suggestions.length === 0) {
      void getNsoLeafrefValues(sourceId, field.leafrefTarget).then(setSuggestions)
    }
  }
  return (
    <>
      <input
        id={id}
        className="ns-input"
        type="text"
        inputMode={field.input === 'number' ? 'numeric' : undefined}
        value={text}
        placeholder={field.default !== undefined ? `Default: ${field.default}` : field.typeName ?? ''}
        onChange={e => onChange(e.target.value === '' ? undefined : e.target.value)}
        onFocus={loadSuggestions}
        list={field.leafrefTarget || field.enumValues?.length ? listId : undefined}
        disabled={disabled}
        spellCheck={false}
        autoComplete="off"
      />
      {(field.leafrefTarget || field.enumValues?.length) && (
        <datalist id={listId}>
          {[...(field.enumValues ?? []), ...suggestions].map(s => <option key={s} value={s} />)}
        </datalist>
      )}
    </>
  )
}

interface GroupProps {
  sourceId: string
  field: NsoField
  value: NsoValue
  onChange: (v: NsoValue) => void
  disabled?: boolean
}

function ContainerControl({ sourceId, field, value, onChange, disabled }: GroupProps) {
  const group = asGroup(value)
  const present = group.__present === true
  const hasContent = Object.keys(group).some(k => k !== '__present')
  const [open, setOpen] = useState(hasContent || present)
  const children = field.children ?? []
  return (
    <fieldset className="nso-form-group">
      <legend>
        <button type="button" className="nso-form-toggle" onClick={() => setOpen(o => !o)} aria-expanded={open}>
          <span aria-hidden="true">{open ? '▾' : '▸'}</span> {field.name}
        </button>
        {field.presence && (
          <label className="nso-form-check">
            <input
              type="checkbox"
              checked={present || hasContent}
              onChange={e => {
                if (e.target.checked) { onChange({ ...group, __present: true }); setOpen(true) } else onChange(undefined)
              }}
              disabled={disabled}
            />
            <span>Enabled</span>
          </label>
        )}
      </legend>
      {open && (
        <>
          {field.description && <p className="form-hint">{field.description}</p>}
          {children.length > 0 && (
            <NsoSchemaForm
              sourceId={sourceId}
              fields={children}
              values={group}
              onChange={next => {
                const keep = Object.keys(next).length > 0
                onChange(keep ? next : undefined)
              }}
              disabled={disabled}
            />
          )}
        </>
      )}
    </fieldset>
  )
}

function ListControl({ sourceId, field, value, onChange, disabled }: GroupProps) {
  const rows = Array.isArray(value) ? (value as NsoValues[]) : []
  const update = (next: NsoValues[]) => onChange(next.length ? next : undefined)
  const title = (row: NsoValues, i: number) => {
    const keys = (field.keys ?? []).map(k => row[k]).filter(v => typeof v === 'string' && v !== '')
    return keys.length ? keys.join(' ') : `New ${field.name} ${i + 1}`
  }
  return (
    <fieldset className="nso-form-group">
      <legend>
        <span className="nso-form-list-name">{field.name}</span>
        <span className="nso-form-tag">list{rows.length ? ` · ${rows.length}` : ''}</span>
        <button type="button" className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => update([...rows, {}])} disabled={disabled}>+ Add</button>
      </legend>
      {field.description && <p className="form-hint">{field.description}</p>}
      {rows.map((row, i) => (
        <div className="nso-form-row" key={i}>
          <div className="nso-form-row-head">
            <span>{title(row, i)}</span>
            <button
              type="button"
              className="ns-btn ns-btn--small ns-btn--ghost ns-btn--danger"
              onClick={() => update(rows.filter((_, j) => j !== i))}
              disabled={disabled}
              aria-label={`Remove ${title(row, i)}`}
            >Remove</button>
          </div>
          <NsoSchemaForm
            sourceId={sourceId}
            fields={field.children ?? []}
            values={row}
            onChange={next => update(rows.map((r, j) => (j === i ? next : r)))}
            disabled={disabled}
          />
        </div>
      ))}
    </fieldset>
  )
}

function ChoiceControl({ sourceId, field, value, onChange, disabled }: GroupProps) {
  const id = useId()
  const group = asGroup(value)
  const cases = field.cases ?? []
  const active = typeof group.__case === 'string' ? group.__case : ''
  const chosen = cases.find(c => c.name === active)
  return (
    <fieldset className="nso-form-group">
      <legend><span className="nso-form-list-name">{field.name}</span><span className="nso-form-tag">choice</span></legend>
      {field.description && <p className="form-hint">{field.description}</p>}
      <div className="form-group">
        <label htmlFor={id}>Option</label>
        <select
          id={id}
          className="ns-select"
          value={active}
          // Switching case drops the other case's values: only one may be set.
          onChange={e => onChange(e.target.value ? { __case: e.target.value } : undefined)}
          disabled={disabled}
        >
          <option value="">{field.mandatory ? 'Choose…' : 'Not set'}</option>
          {cases.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
        </select>
      </div>
      {chosen && (
        <NsoSchemaForm
          sourceId={sourceId}
          fields={chosen.children}
          values={group}
          onChange={next => onChange({ ...next, __case: chosen.name })}
          disabled={disabled}
        />
      )}
    </fieldset>
  )
}
