// NsoStepEditor — the editor for a MOP step whose source is NSO. Every form,
// list, key and action comes from the NSO server's model; the step stores the
// RESTCONF request it will send (`nso_request`) plus what the editor needs to
// reopen it (`nso_path`, `nso_keys`, `nso_operation`, `nso_body`).

import { useEffect, useMemo, useState } from 'react';
import type { MopStep, NsoStepKind, NsoStepRequest } from '../../types/change';
import type { Session } from '../../api/sessions';
import {
  getNsoModel, listNsoDevices, listNsoServicePoints, nsoModuleResolver, nsoRestconf,
  type NsoDevice, type NsoServicePoint,
} from '../../api/nso';
import { getErrorMessage } from '../../api/errors';
import {
  buildEditRequest, buildFormModel, firstInstance, instancePath, jsonToValues, keypathToRestconf,
  keypathWithKeys, rowKeys, schemaActions, type NsoField, type NsoValues,
} from '../../lib/nsoSchema';
import { detectPayloadFormat, prepareTransaction } from '../../lib/nsoTransaction';
import { nsoSchemaLookup, toNsoCli } from '../../lib/nsoMopCli';
import NsoSchemaForm from '../nso/NsoSchemaForm';
import NsoCodeView from '../nso/NsoCodeView';
import MopCodeEditor from './MopCodeEditor';
import {
  defaultNsoKind, isReadOnlyNsoAction, nsoKindsFor, nsoServiceLabel, phaseLabel, stepAppliesToDevice,
} from './mopHelpers';

type Patch = Partial<MopStep>;

export interface NsoStepEditorProps {
  step: MopStep;
  sourceId: string | null;
  /** session id → NSO device name (Devices tab) */
  deviceMap: Record<string, string>;
  sessions: Session[];
  planSteps: MopStep[];
  onChange: (patch: Patch) => void;
}

const KIND_LABEL: Record<NsoStepKind, string> = {
  service: 'Service',
  config: 'Device config',
  payload: 'Payload',
  check: 'Check',
  rollback: 'Rollback',
};

/** Fields reset when the kind changes. */
const CLEARED: Patch = {
  nso_request: undefined, nso_path: undefined, nso_keys: undefined, nso_operation: undefined,
  nso_body: undefined, nso_body_format: undefined, nso_target_label: undefined, nso_rollback_of: undefined,
};

function useModuleOf(sourceId: string | null) {
  const [moduleOf, setModuleOf] = useState<{ id: string; fn: (p: string) => string } | null>(null);
  useEffect(() => {
    if (!sourceId) return;
    let live = true;
    nsoModuleResolver(sourceId).then(fn => { if (live) setModuleOf({ id: sourceId, fn }); }).catch(() => {});
    return () => { live = false; };
  }, [sourceId]);
  return moduleOf && moduleOf.id === sourceId ? moduleOf.fn : null;
}

function useNsoDevices(sourceId: string | null) {
  const [state, setState] = useState<{ id: string; devices: NsoDevice[] } | null>(null);
  useEffect(() => {
    if (!sourceId) return;
    let live = true;
    listNsoDevices(sourceId).then(d => { if (live) setState({ id: sourceId, devices: d }); }).catch(() => {});
    return () => { live = false; };
  }, [sourceId]);
  return state && state.id === sourceId ? state.devices : null;
}

function useServicePoints(sourceId: string) {
  const [state, setState] = useState<{ id: string; points: NsoServicePoint[]; error?: string } | null>(null);
  useEffect(() => {
    let live = true;
    listNsoServicePoints(sourceId)
      .then(points => { if (live) setState({ id: sourceId, points }); })
      .catch(e => { if (live) setState({ id: sourceId, points: [], error: getErrorMessage(e, 'Could not read the service list from NSO') }); });
    return () => { live = false; };
  }, [sourceId]);
  return state && state.id === sourceId ? state : null;
}

/** A list/container model at a keypath, plus its instances. */
function useModel(sourceId: string, path: string | undefined) {
  const [state, setState] = useState<{ key: string; model: NsoField | null; instances: string[][] | null; error?: string } | null>(null);
  const key = `${sourceId}|${path ?? ''}`;
  useEffect(() => {
    if (!path) return;
    let live = true;
    getNsoModel(sourceId, path, { withInstances: true })
      .then(({ schema, instances }) => { if (live) setState({ key, model: buildFormModel(schema), instances }); })
      .catch(e => { if (live) setState({ key, model: null, instances: null, error: getErrorMessage(e, 'Could not read the model from NSO') }); });
    return () => { live = false; };
  }, [sourceId, path, key]);
  return state && state.key === key ? state : null;
}

function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string; options: { value: T; label: string }[]; value: T | undefined; onChange: (v: T) => void;
}) {
  return (
    <div className="mop-step-source-segmented" role="radiogroup" aria-label={label}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={`mop-step-source-btn${value === o.value ? ' active' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function NsoStepEditor(props: NsoStepEditorProps) {
  const { step, sourceId, onChange } = props;
  const kinds = nsoKindsFor(step.step_type);
  const kind = step.nso_kind && kinds.includes(step.nso_kind) ? step.nso_kind : defaultNsoKind(step.step_type);
  return (
    <div className="mop-nso-step">
      <Segmented
        label="NSO step kind"
        options={kinds.map(k => ({ value: k, label: KIND_LABEL[k] }))}
        value={kind}
        onChange={k => { if (k !== step.nso_kind) onChange({ ...CLEARED, nso_kind: k }); }}
      />
      {!sourceId ? (
        <p className="mop-nso-step-note">Choose the NSO server in the Devices tab to build this step from its model.</p>
      ) : kind === 'service' ? (
        <ServiceEditor {...props} sourceId={sourceId} />
      ) : kind === 'config' ? (
        <ConfigEditor {...props} sourceId={sourceId} />
      ) : kind === 'payload' ? (
        <PayloadEditor {...props} />
      ) : kind === 'check' ? (
        <CheckEditor {...props} sourceId={sourceId} />
      ) : (
        <RollbackEditor {...props} />
      )}
    </div>
  );
}

type WithSource = NsoStepEditorProps & { sourceId: string };

// === Service ===

function ServiceEditor({ step, sourceId, onChange }: WithSource) {
  const points = useServicePoints(sourceId);
  const moduleOf = useModuleOf(sourceId);
  const path = step.nso_path;
  const modelState = useModel(sourceId, path);
  const model = modelState?.model ?? null;
  const keys = step.nso_keys && step.nso_keys.length > 0 ? step.nso_keys : undefined;
  const op = step.nso_operation === 'delete' ? 'delete' : keys ? 'replace' : 'create';
  const [tab, setTab] = useState<'form' | 'json'>('form');
  const [loadError, setLoadError] = useState<string | null>(null);

  const parsedBody = useMemo(() => {
    if (!step.nso_body) return { ok: true as const, value: null };
    try { return { ok: true as const, value: JSON.parse(step.nso_body) as unknown }; } catch (e) { return { ok: false as const, error: (e as Error).message }; }
  }, [step.nso_body]);
  const values: NsoValues = useMemo(() => {
    if (!model || !parsedBody.ok || !parsedBody.value) return {};
    const entry = firstInstance(parsedBody.value);
    return entry ? jsonToValues(model.children ?? [], entry) : {};
  }, [model, parsedBody]);

  // The form's own values while editing: rows it just added are still empty
  // and would vanish if re-read from the JSON. Any other change to the JSON
  // (JSON tab, loading an instance) wins, because its body differs.
  const [draft, setDraft] = useState<{ body: string | undefined; values: NsoValues } | null>(null);
  const formValues = draft && draft.body === step.nso_body ? draft.values : values;

  const label = (k: string[] | null | undefined) => `${model?.name ?? 'service'} ${k && k.length ? k.join(' ') : '(new)'}`;

  /** Writes the request for these values; returns the JSON body it wrote. */
  const emit = (nextValues: NsoValues, nextKeys: string[] | undefined, nextOp: 'create' | 'replace' | 'delete'): string | undefined => {
    if (!model || !path || !moduleOf) return undefined;
    if (nextOp === 'delete' && nextKeys) {
      onChange({
        nso_path: path, nso_keys: nextKeys, nso_operation: 'delete', nso_body: undefined, nso_body_format: undefined,
        nso_request: { method: 'DELETE', path: instancePath(path, nextKeys, moduleOf) }, nso_target_label: `delete ${label(nextKeys)}`,
      });
      return undefined;
    }
    const req = buildEditRequest(model, path, nextValues, moduleOf, nextKeys ? 'replace' : 'create', nextKeys);
    const instKeys = nextKeys ?? rowKeys(model, nextValues);
    const request: NsoStepRequest = { ...req, instance_path: instKeys ? instancePath(path, instKeys, moduleOf) : undefined };
    const body = JSON.stringify(req.body ?? {}, null, 2);
    onChange({
      nso_path: path, nso_keys: nextKeys, nso_operation: nextKeys ? 'replace' : 'create',
      nso_body: body, nso_body_format: 'json', nso_request: request, nso_target_label: label(instKeys),
    });
    return body;
  };

  const emitJson = (text: string) => {
    if (!model || !path || !moduleOf) return;
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { onChange({ nso_body: text, nso_request: undefined }); return; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { onChange({ nso_body: text, nso_request: undefined }); return; }
    const base = buildEditRequest(model, path, {}, moduleOf, keys ? 'replace' : 'create', keys);
    const entry = firstInstance(parsed);
    const instKeys = keys ?? (entry ? rowKeys(model, jsonToValues(model.children ?? [], entry)) : null);
    onChange({
      nso_body: text, nso_body_format: 'json', nso_target_label: label(instKeys),
      nso_request: { ...base, body: parsed, instance_path: instKeys ? instancePath(path, instKeys, moduleOf) : undefined },
    });
  };

  const chooseInstance = async (raw: string) => {
    setLoadError(null);
    if (!raw) {
      onChange({ nso_keys: undefined, nso_operation: 'create', nso_body: undefined, nso_request: undefined, nso_target_label: label(null) });
      return;
    }
    const k = JSON.parse(raw) as string[];
    if (!model || !path || !moduleOf) return;
    try {
      const res = await nsoRestconf(sourceId, { method: 'GET', path: `${instancePath(path, k, moduleOf)}?content=config` });
      if (!res.ok && res.status !== 404 && res.status !== 204) throw new Error(res.error ?? `NSO returned HTTP ${res.status}`);
      const entry = res.ok ? firstInstance(res.data) : null;
      emit(entry ? jsonToValues(model.children ?? [], entry) : {}, k, 'replace');
    } catch (e) {
      setLoadError(getErrorMessage(e, 'Could not read the instance'));
    }
  };

  return (
    <div className="mop-nso-editor">
      <div className="mop-nso-row">
        <label>
          <span>Service</span>
          <select
            aria-label="Service"
            value={path ?? ''}
            onChange={e => onChange({ ...CLEARED, nso_kind: 'service', nso_path: e.target.value || undefined, nso_operation: 'create' })}
          >
            <option value="">{points ? 'Choose a service…' : 'Loading…'}</option>
            {(points?.points ?? []).map(p => <option key={p.path} value={p.path} title={p.path}>{nsoServiceLabel(p)}</option>)}
          </select>
        </label>
        {path && model?.kind === 'list' && (
          <label>
            <span>Instance</span>
            <select aria-label="Instance" value={keys ? JSON.stringify(keys) : ''} onChange={e => { void chooseInstance(e.target.value); }}>
              <option value="">New instance</option>
              {(modelState?.instances ?? []).map(k => <option key={k.join('\u0000')} value={JSON.stringify(k)}>{k.join(' ')}</option>)}
            </select>
          </label>
        )}
        {path && model && (
          <Segmented
            label="Operation"
            options={keys ? [{ value: 'replace', label: 'Replace' }, { value: 'delete', label: 'Delete' }] : [{ value: 'create', label: 'Create' }]}
            value={op}
            onChange={o => emit(values, keys, o as 'create' | 'replace' | 'delete')}
          />
        )}
      </div>
      {points?.error && <p className="mop-nso-step-error" role="alert">{points.error}</p>}
      {modelState?.error && <p className="mop-nso-step-error" role="alert">{modelState.error}</p>}
      {loadError && <p className="mop-nso-step-error" role="alert">{loadError}</p>}
      {path && model && op !== 'delete' && (
        <>
          <div className="mop-nso-tabs" role="tablist" aria-label="Service input">
            <button type="button" role="tab" aria-selected={tab === 'form'} className={tab === 'form' ? 'active' : ''} onClick={() => setTab('form')}>Form</button>
            <button type="button" role="tab" aria-selected={tab === 'json'} className={tab === 'json' ? 'active' : ''} onClick={() => setTab('json')}>JSON</button>
          </div>
          {tab === 'form' ? (
            parsedBody.ok ? (
              <NsoSchemaForm sourceId={sourceId} fields={model.children ?? []} values={formValues} onChange={v => setDraft({ body: emit(v, keys, op), values: v })} lockKeys={!!keys} />
            ) : (
              <p className="mop-nso-step-error">The JSON is not valid ({parsedBody.error}); fix it in the JSON tab.</p>
            )
          ) : (
            <>
              <MopCodeEditor
                ariaLabel="Service payload"
                language="json"
                minLines={8}
                maxLines={24}
                value={step.nso_body ?? ''}
                onChange={emitJson}
              />
              {!parsedBody.ok && <p className="mop-nso-step-error">Not valid JSON: {parsedBody.error}</p>}
            </>
          )}
        </>
      )}
    </div>
  );
}

// === Device config ===

function ConfigEditor({ step, sourceId, deviceMap, sessions, onChange }: WithSource) {
  const devices = useNsoDevices(sourceId);
  const lookup = useMemo(() => nsoSchemaLookup(sourceId), [sourceId]);
  const targets = useMemo(
    () => Object.entries(deviceMap)
      .filter(([sid]) => stepAppliesToDevice(step, sid))
      .map(([sid, name]) => ({ sid, name, session: sessions.find(s => s.id === sid) })),
    [deviceMap, sessions, step],
  );
  const [previews, setPreviews] = useState<{ key: string; items: { name: string; text: string; errors: string[] }[] } | null>(null);
  const previewKey = `${step.command}|${targets.map(t => t.name).join(',')}|${devices ? 'd' : ''}`;
  useEffect(() => {
    if (!devices) return;
    let live = true;
    Promise.all(targets.map(async t => {
      const ned = devices.find(d => d.name === t.name)?.nedType ?? null;
      const r = await toNsoCli(step.command, { name: t.name, nedType: ned }, lookup);
      return { name: t.name, ...r };
    })).then(items => { if (live) setPreviews({ key: previewKey, items }); });
    return () => { live = false; };
  }, [previewKey, devices, targets, step.command, lookup]);
  const shown = previews && previews.key === previewKey ? previews.items : null;

  return (
    <div className="mop-nso-editor">
      <MopCodeEditor
        ariaLabel="Device commands"
        language="netcli"
        minLines={6}
        maxLines={24}
        placeholder="Device CLI, as you would paste it on the device (Junos: set/delete lines)"
        value={step.command}
        onChange={v => onChange({ command: v, nso_target_label: `${targets.length} device${targets.length === 1 ? '' : 's'}` })}
      />
      {targets.length === 0 ? (
        <p className="mop-nso-step-note">Map sessions to NSO devices in the Devices tab to see what NSO will be sent.</p>
      ) : (
        <div className="mop-nso-preview" aria-label="As sent to NSO">
          <div className="mop-nso-preview-title">As sent to NSO</div>
          {(shown ?? []).map(p => (
            <div key={p.name} className="mop-nso-preview-device">
              {p.errors.length > 0 && (
                <ul className="mop-nso-step-error">{p.errors.map(e => <li key={e}>{e}</li>)}</ul>
              )}
              {p.text && (
                <>
                  {targets.length > 1 && <div className="mop-nso-preview-title">{p.name}</div>}
                  <NsoCodeView value={p.text} language="netcli" path={`mop-nso-preview/${p.name}`} lines={Math.min(12, p.text.split('\n').length)} ariaLabel={`As sent to NSO: ${p.name}`} />
                </>
              )}
            </div>
          ))}
          {!shown && <p className="mop-nso-step-note">Reading the device models…</p>}
        </div>
      )}
    </div>
  );
}

// === Payload ===

function PayloadEditor({ step, onChange }: NsoStepEditorProps) {
  const operation = step.nso_operation === 'replace' || step.nso_operation === 'create' ? step.nso_operation : 'merge';
  const path = step.nso_path ?? '/data';
  const text = step.nso_body ?? '';
  const prepared = text.trim() ? prepareTransaction({ text, operation, path }) : null;

  const update = (next: { operation?: typeof operation; path?: string; text?: string }) => {
    const o = next.operation ?? operation;
    const p = next.path ?? path;
    const t = next.text ?? text;
    const r = t.trim() ? prepareTransaction({ text: t, operation: o, path: p }) : null;
    let request: NsoStepRequest | undefined;
    if (r?.ok) {
      const { method, path: rp, body, body_xml } = r.request;
      request = { method: method as NsoStepRequest['method'], path: rp, body, body_xml };
    }
    onChange({
      nso_operation: o, nso_path: p, nso_body: t, nso_body_format: detectPayloadFormat(t) ?? undefined,
      nso_request: request, nso_target_label: `${o} ${p}`,
    });
  };

  return (
    <div className="mop-nso-editor">
      <div className="mop-nso-row">
        <Segmented
          label="Payload operation"
          options={[{ value: 'merge', label: 'Merge' }, { value: 'replace', label: 'Replace' }, { value: 'create', label: 'Create' }]}
          value={operation}
          onChange={o => update({ operation: o })}
        />
        <label>
          <span>Target path</span>
          <input aria-label="Target path" value={path} onChange={e => update({ path: e.target.value })} spellCheck={false} />
        </label>
      </div>
      <MopCodeEditor
        ariaLabel="NSO payload"
        language={detectPayloadFormat(text) === 'xml' ? 'xml' : 'json'}
        minLines={8}
        maxLines={24}
        placeholder="JSON or XML, as RESTCONF takes it"
        value={text}
        onChange={v => update({ text: v })}
      />
      {prepared && !prepared.ok && <p className="mop-nso-step-error" role="alert">{prepared.error}</p>}
    </div>
  );
}

// === Check ===

const DEVICE_LIST = '/ncs:devices/device';

function CheckEditor({ step, sourceId, deviceMap, onChange }: WithSource) {
  const devices = useNsoDevices(sourceId);
  const points = useServicePoints(sourceId);
  const moduleOf = useModuleOf(sourceId);
  const base = step.nso_path;
  // Until a service is picked there is no path to tell the target from, so
  // the choice itself is remembered here.
  const [chosen, setChosen] = useState<'device' | 'service'>(base && base !== DEVICE_LIST ? 'service' : 'device');
  const target: 'device' | 'service' = base ? (base !== DEVICE_LIST ? 'service' : 'device') : chosen;
  const keys = step.nso_keys ?? [];
  const serviceModel = useModel(sourceId, target === 'service' ? base : undefined);
  const action = step.nso_request?.path.split('/').pop() ?? '';
  const instanceKeypath = base && keys.length > 0 ? keypathWithKeys(base, keys) : null;

  const [actions, setActions] = useState<{ key: string; list: { name: string; description: string }[] } | null>(null);
  useEffect(() => {
    if (!instanceKeypath) return;
    let live = true;
    getNsoModel(sourceId, instanceKeypath, { levels: 1 })
      .then(({ schema }) => { if (live) setActions({ key: instanceKeypath, list: schemaActions(schema) }); })
      .catch(() => { if (live) setActions({ key: instanceKeypath, list: [] }); });
    return () => { live = false; };
  }, [sourceId, instanceKeypath]);
  const allActions = actions && actions.key === instanceKeypath ? actions.list : null;
  const [showAll, setShowAll] = useState(false);
  // Always keep the chosen action visible, even if it would be filtered out.
  const actionList = allActions && (showAll ? allActions : allActions.filter(a => isReadOnlyNsoAction(a.name) || a.name === action));

  const build = (name: string, inputText: string | undefined) => {
    if (!instanceKeypath || !moduleOf || !name) { onChange({ nso_request: undefined, nso_body: inputText }); return; }
    let input: unknown = undefined;
    if (inputText && inputText.trim()) {
      try { input = JSON.parse(inputText); } catch { onChange({ nso_body: inputText, nso_request: undefined }); return; }
    }
    const path = `/data${keypathToRestconf(`${instanceKeypath}/${name}`, moduleOf)}`;
    const hasInput = input && typeof input === 'object' && Object.keys(input as object).length > 0;
    onChange({
      nso_body: inputText, nso_target_label: `${keys.join(' ')} ${name}`,
      nso_request: hasInput ? { method: 'POST', path, body: { input } } : { method: 'POST', path },
    });
  };

  // Devices this step applies to that the Devices tab already mapped to NSO.
  const mappedNames = useMemo(
    () => Object.entries(deviceMap).filter(([sid]) => stepAppliesToDevice(step, sid)).map(([, name]) => name),
    [deviceMap, step],
  );
  // One mapped device is the obvious target; with several there is no guess.
  const defaultDevice = mappedNames.length === 1 ? mappedNames[0] : undefined;
  const deviceTarget = (name: string | undefined) => ({ nso_path: DEVICE_LIST, nso_keys: name ? [name] : undefined, nso_request: undefined });

  // A brand-new check step (no target yet) starts on the mapped device.
  const pristine = !base && target === 'device';
  useEffect(() => {
    if (pristine && defaultDevice) onChange(deviceTarget(defaultDevice));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a pristine step is defaulted
  }, [pristine, defaultDevice]);

  const mapped = new Set(mappedNames);
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  const mappedDevices = (devices ?? []).filter(d => mapped.has(d.name)).sort(byName);
  const otherDevices = (devices ?? []).filter(d => !mapped.has(d.name)).sort(byName);
  const deviceOption = (d: { name: string }) => <option key={d.name} value={d.name}>{d.name}</option>;
  const inputInvalid = (() => { if (!step.nso_body?.trim()) return false; try { JSON.parse(step.nso_body); return false; } catch { return true; } })();

  return (
    <div className="mop-nso-editor">
      <div className="mop-nso-row">
        <Segmented
          label="Check target"
          options={[{ value: 'device', label: 'Device' }, { value: 'service', label: 'Service instance' }]}
          value={target}
          onChange={t => {
            setChosen(t as 'device' | 'service');
            onChange({ ...CLEARED, nso_kind: 'check', ...(t === 'device' ? deviceTarget(defaultDevice) : { nso_path: undefined }) });
          }}
        />
        {target === 'device' ? (
          <label>
            <span>NSO device</span>
            <select aria-label="NSO device" value={keys[0] ?? ''} onChange={e => onChange(deviceTarget(e.target.value || undefined))}>
              <option value="">{devices ? 'Choose a device…' : 'Loading…'}</option>
              {mappedDevices.length > 0 && (
                <optgroup label="Mapped on the Devices tab">{mappedDevices.map(deviceOption)}</optgroup>
              )}
              {mappedDevices.length > 0 && otherDevices.length > 0
                ? <optgroup label="Other NSO devices">{otherDevices.map(deviceOption)}</optgroup>
                : otherDevices.map(deviceOption)}
            </select>
          </label>
        ) : (
          <>
            <label>
              <span>Service</span>
              <select aria-label="Service" value={base ?? ''} onChange={e => onChange({ nso_path: e.target.value || undefined, nso_keys: undefined, nso_request: undefined })}>
                <option value="">{points ? 'Choose a service…' : 'Loading…'}</option>
                {(points?.points ?? []).map(p => <option key={p.path} value={p.path} title={p.path}>{nsoServiceLabel(p)}</option>)}
              </select>
            </label>
            {base && (
              <label>
                <span>Instance</span>
                <select aria-label="Instance" value={keys.length ? JSON.stringify(keys) : ''} onChange={e => onChange({ nso_keys: e.target.value ? JSON.parse(e.target.value) as string[] : undefined, nso_request: undefined })}>
                  <option value="">Choose an instance…</option>
                  {(serviceModel?.instances ?? []).map(k => <option key={k.join('\u0000')} value={JSON.stringify(k)}>{k.join(' ')}</option>)}
                </select>
              </label>
            )}
          </>
        )}
        {instanceKeypath && (
          <label>
            <span>Action</span>
            <select aria-label="Action" value={action} onChange={e => build(e.target.value, step.nso_body)}>
              <option value="">{actionList ? 'Choose an action…' : 'Loading…'}</option>
              {(actionList ?? []).map(a => <option key={a.name} value={a.name}>{a.name}</option>)}
            </select>
          </label>
        )}
        {instanceKeypath && (
          <label className="mop-nso-inline-check">
            <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />
            <span>Show all actions</span>
          </label>
        )}
      </div>
      {instanceKeypath && showAll && (
        <p className="mop-nso-step-warn" role="note">Runs without a dry-run or approval</p>
      )}
      {instanceKeypath && action && (
        <>
          <MopCodeEditor
            ariaLabel="Action input"
            language="json"
            minLines={3}
            maxLines={12}
            placeholder='Optional input, e.g. {"outformat": "cli"}'
            value={step.nso_body ?? ''}
            onChange={v => build(action, v)}
          />
          {inputInvalid && <p className="mop-nso-step-error">The input is not valid JSON.</p>}
        </>
      )}
    </div>
  );
}

// === Rollback ===

function RollbackEditor({ step, planSteps, onChange }: NsoStepEditorProps) {
  const targets = planSteps.filter(s =>
    s.id !== step.id && s.execution_source === 'nso' && s.step_type === 'change' &&
    (s.nso_kind === 'service' || s.nso_kind === 'config' || s.nso_kind === 'payload'));
  const name = (s: MopStep) => s.nso_target_label || s.description || s.command || s.id;
  const optionText = (s: MopStep) => {
    const sameType = planSteps.filter(p => p.step_type === s.step_type);
    const n = sameType.findIndex(p => p.id === s.id) + 1;
    const kindName = KIND_LABEL[s.nso_kind ?? 'service'].toLowerCase();
    const first = s.command.split('\n').find(l => l.trim())?.trim();
    const label = s.nso_kind === 'config' && first ? (first.length > 40 ? `${first.slice(0, 40)}…` : first) : name(s);
    return `${phaseLabel(s.step_type)} #${n}: ${kindName} ${label}`;
  };
  return (
    <div className="mop-nso-editor">
      <label>
        <span>Step to undo</span>
        <select
          aria-label="Step to undo"
          value={step.nso_rollback_of ?? ''}
          onChange={e => {
            const t = targets.find(s => s.id === e.target.value);
            onChange({ nso_rollback_of: t?.id, nso_target_label: t ? `undo ${name(t)}` : undefined });
          }}
        >
          <option value="">{targets.length ? 'Choose an NSO change step…' : 'No NSO change steps in this plan'}</option>
          {targets.map(s => <option key={s.id} value={s.id}>{optionText(s)}</option>)}
        </select>
      </label>
      <p className="mop-nso-step-note">NSO undoes exactly that step's commit (a selective rollback). If it never committed, this step is skipped.</p>
    </div>
  );
}
