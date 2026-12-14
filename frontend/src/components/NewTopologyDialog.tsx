import { useState, useEffect } from 'react';
import { listSessions, type Session } from '../api/sessions';
import { listEnterpriseDevices, type DeviceSummary } from '../api/enterpriseDevices';
import { getCurrentMode } from '../api/client';
import { useSubmitting } from '../hooks/useSubmitting';
import './NewTopologyDialog.css';
import AITabInput from './AITabInput';
import SearchField from './SearchField';

import DialogFooter from './DialogFooter';
import ModalFrame from './ModalFrame';
interface NewTopologyDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Sync or async — the dialog tracks pending state if it returns a Promise. */
  onStartDiscovery: (name: string, sessions: { id: string; name: string; host?: string; profileId?: string; cliFlavor?: string; credentialId?: string; snmpCredentialId?: string }[]) => void | Promise<void>;
  connectedSessionIds: string[];
  /** Create an empty topology to build by hand. Resolve false to keep the dialog open (failure). */
  onCreateBlank?: (name: string) => void | boolean | Promise<void | boolean>;
}

export default function NewTopologyDialog({
  isOpen,
  onClose,
  onStartDiscovery,
  connectedSessionIds,
  onCreateBlank,
}: NewTopologyDialogProps) {
  const [name, setName] = useState('');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [enterpriseDevices, setEnterpriseDevices] = useState<DeviceSummary[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const isEnterprise = getCurrentMode() === 'enterprise';
  // Key on the id list's contents, not the array identity — App used to pass
  // a fresh array on every render, which re-ran the load effect (and the form
  // reset) mid-typing.
  const connectedSessionKey = connectedSessionIds.join(',');

  useEffect(() => {
    if (!isOpen) return;
    const connectedIds = connectedSessionKey ? connectedSessionKey.split(',') : [];

    async function load() {
      try {
        if (isEnterprise) {
          const response = await listEnterpriseDevices({ limit: 1000 });
          setEnterpriseDevices(response.items);
          // Pre-select all devices
          setSelectedIds(response.items.map(d => d.id));
        } else {
          const data = await listSessions();
          const activeSessions = data.filter(s => connectedIds.includes(s.id));
          setSessions(activeSessions);
          setSelectedIds(connectedIds);
        }
      } catch (err) {
        console.error('Failed to load devices:', err);
      }
    }
    load();
  }, [isOpen, connectedSessionKey, isEnterprise]);

  // Reset the form only when the dialog opens, never on a session-list change.
  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setError(null);
    setSearchQuery('');
  }, [isOpen]);

  const { submitting, run } = useSubmitting();

  const handleCreateBlank = () => {
    if (!onCreateBlank) return;
    if (!name.trim()) {
      setError('Please enter a name');
      return;
    }
    run(async () => {
      const ok = await Promise.resolve(onCreateBlank(name.trim()));
      if (ok !== false) onClose();
    });
  };

  const handleStartDiscovery = () => {
    if (!name.trim()) {
      setError('Please enter a name');
      return;
    }
    if (selectedIds.length === 0) {
      setError('Please select at least one device');
      return;
    }

    run(async () => {
      await runStartDiscovery();
    });
  };

  const runStartDiscovery = async () => {
    if (isEnterprise) {
      const selected = enterpriseDevices
        .filter(d => selectedIds.includes(d.id))
        .map(d => ({
          id: d.id,
          name: d.name,
          host: d.host,
          credentialId: d.default_credential_id || undefined,
          snmpCredentialId: d.snmp_credential_id || undefined,
        }));
      await Promise.resolve(onStartDiscovery(name.trim(), selected));
    } else {
      const selected = sessions
        .filter(s => selectedIds.includes(s.id))
        .map(s => ({
          id: s.id,
          name: s.name,
          host: s.host,
          profileId: s.profile_id,
          cliFlavor: s.cli_flavor,
        }));
      await Promise.resolve(onStartDiscovery(name.trim(), selected));
    }
    onClose();
  };

  const toggleItem = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const toggleAll = () => {
    const allIds = isEnterprise
      ? filteredEnterpriseDevices.map(d => d.id)
      : sessions.map(s => s.id);
    const allSelected = allIds.every(id => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !allIds.includes(id)));
    } else {
      setSelectedIds(prev => [...new Set([...prev, ...allIds])]);
    }
  };

  const filteredEnterpriseDevices = searchQuery
    ? enterpriseDevices.filter(d =>
        d.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        d.host.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (d.site && d.site.toLowerCase().includes(searchQuery.toLowerCase()))
      )
    : enterpriseDevices;


  if (!isOpen) return null;

  const totalCount = isEnterprise ? enterpriseDevices.length : sessions.length;

  return (
    <ModalFrame id="new-topology" onDismiss={onClose} clickOutside={false} dismissEnabled={!submitting} className="dialog new-topology-dialog" label="New Topology">
      <div className="dialog-header">
        <h3>New Topology</h3>
        <button className="ns-btn ns-btn--ghost ns-icon-btn" onClick={onClose} disabled={submitting}>x</button>
      </div>

      <div className="dialog-body">
        <div className="form-field">
          <label>Name</label>
          <AITabInput
            value={name}
            onChange={e => setName(e.target.value)}
            onInvalid={e => e.preventDefault()}
            placeholder="e.g., WAN Issue, DC Troubleshooting"
            autoFocus
            aiField="topology_name"
            aiPlaceholder="Name for this topology map"
            aiContext={{ deviceCount: selectedIds.length }}
            onAIValue={(v) => setName(v)}
          />
        </div>

        <div className="form-field">
          <label>
            {isEnterprise ? 'Devices to discover' : 'Active sessions to discover'}
            {totalCount > 0 && (
              <span style={{ marginLeft: 8, fontSize: 11, color: 'var(--color-text-secondary)' }}>
                {selectedIds.length}/{totalCount} selected
                <button
                  type="button"
                  className="ns-btn ns-btn--ghost ns-btn--small"
                  style={{ marginLeft: 6 }}
                  onClick={toggleAll}
                >
                  {selectedIds.length === totalCount ? 'Deselect All' : 'Select All'}
                </button>
              </span>
            )}
          </label>

          {isEnterprise && enterpriseDevices.length > 5 && (
            <SearchField className="topology-device-search" value={searchQuery} onChange={setSearchQuery} placeholder="Search devices..." />
          )}

          <div className="session-checklist">
            {isEnterprise ? (
              <>
                {filteredEnterpriseDevices.map(device => (
                  <label key={device.id} className="session-checkbox">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(device.id)}
                      onChange={() => toggleItem(device.id)}
                    />
                    <span className="status-dot connected" />
                    <span className="session-name">{device.name}</span>
                    <span className="session-host">{device.host}</span>
                    {device.device_type && (
                      <span style={{ fontSize: 9, padding: '1px 5px', background: 'var(--color-accent)', color: 'white', borderRadius: 8, marginLeft: 'auto', textTransform: 'uppercase' }}>
                        {device.device_type}
                      </span>
                    )}
                  </label>
                ))}
                {filteredEnterpriseDevices.length === 0 && enterpriseDevices.length > 0 && (
                  <div className="empty-state">No devices match "{searchQuery}"</div>
                )}
                {enterpriseDevices.length === 0 && (
                  <div className="empty-state">No devices in controller inventory.</div>
                )}
              </>
            ) : (
              <>
                {sessions.map(session => (
                  <label key={session.id} className="session-checkbox">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(session.id)}
                      onChange={() => toggleItem(session.id)}
                    />
                    <span className="status-dot connected" />
                    <span className="session-name">{session.name}</span>
                    <span className="session-host">{session.host}</span>
                  </label>
                ))}
                {sessions.length === 0 && (
                  <div className="empty-state">No active sessions. Open terminal tabs first.</div>
                )}
              </>
            )}
          </div>
        </div>

        {totalCount === 0 && (
          <div className="empty-state">
            Discovery needs at least one connected device. You can still create a blank topology and add devices by hand.
          </div>
        )}

        {error && <div className="error-message">{error}</div>}
      </div>

      <DialogFooter
        primary={{ label: submitting ? 'Starting…' : 'Discover Topology', onClick: handleStartDiscovery, disabled: submitting || !name.trim() || selectedIds.length === 0, title: selectedIds.length === 0 ? 'Select at least one connected device to discover' : undefined }}
        onCancel={onClose}
        cancelDisabled={submitting}
        leading={onCreateBlank && (
          <button
            type="button"
            className="ns-btn ns-btn--secondary"
            onClick={handleCreateBlank}
            disabled={submitting || !name.trim()}
          >
            Create blank topology
          </button>
        )}
      />
    </ModalFrame>
  );
}
