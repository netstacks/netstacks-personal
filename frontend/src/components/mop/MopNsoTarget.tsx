// MopNsoTarget — which NSO server a plan's NSO steps go to, and which NSO
// device each selected session is (for device-config NSO steps).
// Hidden entirely unless NSO is enabled.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { listNsoDevices, listNsoSources, type NsoDevice, type NsoSource } from '../../api/nso';
import type { Session } from '../../api/sessions';
import { useNsoEnabled } from '../../hooks/useNsoEnabled';
import { getErrorMessage } from '../../api/errors';
import { exactNsoMatch } from './nsoLane';

export interface MopNsoTargetProps {
  sourceId: string | null;
  sessions: Session[];
  selectedSessionIds: string[];
  /** session id → NSO device name */
  deviceMap: Record<string, string>;
  onSourceChange: (id: string | null) => void;
  onDeviceMapChange: (map: Record<string, string>) => void;
}

export default function MopNsoTarget(props: MopNsoTargetProps) {
  const enabled = useNsoEnabled();
  if (!enabled) return null;
  return <MopNsoTargetInner {...props} />;
}

function MopNsoTargetInner({
  sourceId,
  sessions,
  selectedSessionIds,
  deviceMap,
  onSourceChange,
  onDeviceMapChange,
}: MopNsoTargetProps) {
  const listId = useId();
  const [sources, setSources] = useState<NsoSource[] | null>(null);
  // Devices of the server they were read from (stale ones never show).
  const [loaded, setLoaded] = useState<{ sourceId: string; devices: NsoDevice[] } | null>(null);
  const [error, setError] = useState<{ sourceId: string | null; message: string } | null>(null);
  const devices = loaded && loaded.sourceId === sourceId ? loaded.devices : null;

  useEffect(() => {
    let live = true;
    listNsoSources()
      .then(s => live && setSources(s))
      .catch(e => live && setError({ sourceId: null, message: getErrorMessage(e, 'Could not reach NSO') }));
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!sourceId) return;
    let live = true;
    listNsoDevices(sourceId)
      .then(d => live && setLoaded({ sourceId, devices: d }))
      .catch(e => live && setError({ sourceId, message: getErrorMessage(e, 'Could not reach NSO') }));
    return () => { live = false; };
  }, [sourceId]);

  const selected = useMemo(
    () => selectedSessionIds.map(id => sessions.find(s => s.id === id)).filter((s): s is Session => !!s),
    [sessions, selectedSessionIds],
  );

  // Fill in sessions NSO knows by name/host; never overwrite a choice.
  const mapRef = useRef(deviceMap);
  useEffect(() => { mapRef.current = deviceMap; }, [deviceMap]);
  useEffect(() => {
    if (!devices) return;
    const next = { ...mapRef.current };
    let changed = false;
    for (const s of selected) {
      if (next[s.id]) continue;
      const m = exactNsoMatch(devices, s);
      if (m) { next[s.id] = m.name; changed = true; }
    }
    if (changed) onDeviceMapChange(next);
  }, [devices, selected, onDeviceMapChange]);

  const changeSource = (id: string) => {
    onSourceChange(id || null);
    onDeviceMapChange({});
  };

  const setDevice = (sessionId: string, name: string) => {
    const next = { ...deviceMap };
    if (name) next[sessionId] = name;
    else delete next[sessionId];
    onDeviceMapChange(next);
  };

  const autoMatch = () => {
    if (!devices) return;
    const next = { ...deviceMap };
    for (const s of selected) {
      if (next[s.id]) continue;
      const m = exactNsoMatch(devices, s);
      if (m) next[s.id] = m.name;
    }
    onDeviceMapChange(next);
  };
  const unmappedCount = selected.filter(s => !deviceMap[s.id]).length;

  return (
    <section className="mop-variables-card mop-nso-target" aria-label="NSO target">
      <header className="mop-nso-target-head">
        <h3 className="mop-nso-target-title">NSO</h3>
        <p className="mop-variables-hint">NSO steps go to this server; device-config steps use the mapping below.</p>
      </header>
      <div className="mop-nso-target-body">
        <label className="mop-nso-target-server">
          <span>Server</span>
          <select aria-label="NSO server" value={sourceId ?? ''} onChange={e => changeSource(e.target.value)}>
            <option value="">None</option>
            {(sources ?? []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        {error && (error.sourceId === null || error.sourceId === sourceId) && (
          <div className="mop-nso-target-error" role="alert">{error.message}</div>
        )}
        {sourceId && selected.length > 0 && (
          <div className="mop-nso-target-mapping">
            <div className="mop-nso-target-maphead">
              <span className="mop-nso-target-subtitle">Session to NSO device</span>
              <button type="button" className="ns-btn ns-btn--small" disabled={!devices || unmappedCount === 0} onClick={autoMatch}>
                Auto-match
              </button>
            </div>
            <datalist id={listId}>
              {(devices ?? []).map(d => <option key={d.name} value={d.name} />)}
            </datalist>
            <table className="mop-nso-target-map">
              <thead>
                <tr><th>Session</th><th>NSO device</th></tr>
              </thead>
              <tbody>
                {selected.map(s => {
                  const mapped = deviceMap[s.id] ?? '';
                  const known = !mapped || !devices || devices.some(d => d.name === mapped);
                  return (
                    <tr key={s.id}>
                      <td>{s.name}</td>
                      <td>
                        <DeviceInput
                          label={`NSO device for ${s.name}`}
                          listId={listId}
                          value={mapped}
                          devices={devices}
                          onCommit={name => setDevice(s.id, name)}
                        />
                        {devices && (!mapped || !known) && <span className="mop-nso-target-warn">not in NSO</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

/** Searchable device field: types freely, commits only a real device name (or empty). */
function DeviceInput({ label, listId, value, devices, onCommit }: {
  label: string; listId: string; value: string; devices: NsoDevice[] | null; onCommit: (name: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      aria-label={label}
      list={listId}
      className="ns-input"
      spellCheck={false}
      autoComplete="off"
      placeholder={devices ? 'Search NSO devices…' : 'Loading…'}
      disabled={!devices}
      value={draft ?? value}
      onChange={e => {
        const v = e.target.value;
        const exact = devices?.find(d => d.name === v) ?? devices?.find(d => d.name.toLowerCase() === v.trim().toLowerCase());
        if (exact) { setDraft(null); onCommit(exact.name); }
        else if (v === '') { setDraft(null); onCommit(''); }
        else setDraft(v);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}
