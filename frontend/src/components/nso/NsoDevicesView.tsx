import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  cliFlavorForNed, getNsoModel, listNsoDevices, matchNsoDevice, nsoDeviceKeypath, nsoDevicePath, nsoRestconf,
  terminalEndpoint, type NsoDevice,
} from '../../api/nso'
import { schemaActions } from '../../lib/nsoSchema'
import { createFolder, createSession, listFolders, listSessions } from '../../api/sessions'
import { listProfiles, type CredentialProfile } from '../../api/profiles'
import { getErrorMessage } from '../../api/errors'
import { showToast } from '../Toast'
import NsoActionRunner, { type NsoActionInfo } from './NsoActionRunner'

/** Device actions offered as buttons when NSO's model has them. */
const PINNED_DEVICE_ACTIONS = ['check-sync', 'compare-config', 'sync-from']
const MAX_CONFIG_CHARS = 400_000

interface Props {
  sourceId: string
  /** Select the device behind this session once the list loads. */
  deviceHint?: { name?: string; host?: string }
}

export default function NsoDevicesView({ sourceId, deviceHint }: Props) {
  const [devices, setDevices] = useState<NsoDevice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [activeName, setActiveName] = useState<string | null>(null)
  const [hintMiss, setHintMiss] = useState<string | null>(null)
  const [actions, setActions] = useState<NsoActionInfo[]>([])
  const [config, setConfig] = useState<{ device: string; text: string; loading: boolean } | null>(null)

  // Import
  const [importOpen, setImportOpen] = useState(false)
  const [profiles, setProfiles] = useState<CredentialProfile[]>([])
  const [profileId, setProfileId] = useState('')
  const [folderName, setFolderName] = useState('NSO')
  const [importing, setImporting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const list = await listNsoDevices(sourceId)
      setDevices(list)
      return list
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load devices from NSO'))
      setDevices([])
      return []
    } finally {
      setLoading(false)
    }
  }, [sourceId])

  useEffect(() => {
    setChecked(new Set())
    setActiveName(null)
    setConfig(null)
    setActions([])
    let cancelled = false
    void load().then(list => {
      if (cancelled) return
      if (deviceHint && (deviceHint.name || deviceHint.host)) {
        const match = matchNsoDevice(list, deviceHint)
        if (match) setActiveName(match.name)
        else if (list.length > 0) setHintMiss(deviceHint.name || deviceHint.host || null)
      }
    })
    return () => { cancelled = true }
    // deviceHint is read once per open; a new request remounts the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load])

  // The actions a device supports come from NSO's model; every device shares it.
  useEffect(() => {
    if (!activeName || actions.length > 0) return
    let cancelled = false
    getNsoModel(sourceId, nsoDeviceKeypath(activeName), { levels: 2 })
      .then(({ schema }) => { if (!cancelled) setActions(schemaActions(schema)) })
      .catch(() => { /* the device list still works without actions */ })
    return () => { cancelled = true }
  }, [sourceId, activeName, actions.length])

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return devices
    return devices.filter(d => [d.name, d.address, d.nedId ?? '', d.description ?? ''].some(s => s.toLowerCase().includes(q)))
  }, [devices, filter])

  const active = devices.find(d => d.name === activeName) ?? null
  const allVisibleChecked = visible.length > 0 && visible.every(d => checked.has(d.name))

  const toggle = (name: string) => {
    setChecked(prev => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const showConfig = async (device: NsoDevice) => {
    setConfig({ device: device.name, text: '', loading: true })
    try {
      const res = await nsoRestconf(sourceId, { method: 'GET', path: `${nsoDevicePath(device.name)}/config` })
      let text = res.ok
        ? (res.data ? JSON.stringify(res.data, null, 2) : res.text ?? 'NSO has no configuration stored for this device. Run sync-from first.')
        : (res.error ?? `NSO returned HTTP ${res.status}`)
      if (text.length > MAX_CONFIG_CHARS) text = `${text.slice(0, MAX_CONFIG_CHARS)}\n… (truncated; ${text.length.toLocaleString()} characters in total)`
      setConfig({ device: device.name, text, loading: false })
    } catch (err) {
      setConfig({ device: device.name, text: getErrorMessage(err, 'Could not read the configuration'), loading: false })
    }
  }

  const openImport = async () => {
    setImportOpen(true)
    try {
      const list = await listProfiles()
      setProfiles(list)
      if (!profileId && list.length > 0) setProfileId(list[0].id)
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not load credential profiles'), 'error')
    }
  }

  const runImport = async () => {
    if (!profileId) {
      showToast('Choose a credential profile for the new sessions', 'warning')
      return
    }
    setImporting(true)
    try {
      const [sessions, folders] = await Promise.all([listSessions(), listFolders()])
      const known = new Set(sessions.flatMap(s => [s.host.toLowerCase(), s.name.toLowerCase()]))
      let folderId: string | null = null
      const wanted = folderName.trim()
      if (wanted) {
        const existing = folders.find(f => f.parent_id === null && f.name.toLowerCase() === wanted.toLowerCase())
        folderId = existing ? existing.id : (await createFolder(wanted)).id
      }
      let created = 0
      let skipped = 0
      const failed: string[] = []
      for (const device of devices.filter(d => checked.has(d.name))) {
        if (!device.address || known.has(device.address.toLowerCase()) || known.has(device.name.toLowerCase())) {
          skipped++
          continue
        }
        const { protocol, port } = terminalEndpoint(device)
        try {
          await createSession({
            name: device.name,
            host: device.address,
            port,
            protocol,
            profile_id: profileId,
            folder_id: folderId,
            cli_flavor: cliFlavorForNed(device.nedId),
          })
          created++
        } catch {
          failed.push(device.name)
        }
      }
      window.dispatchEvent(new Event('sessions-changed'))
      const parts = [`${created} session${created === 1 ? '' : 's'} created`]
      if (skipped) parts.push(`${skipped} skipped (already a session, or no address)`)
      if (failed.length) parts.push(`${failed.length} failed: ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? '…' : ''}`)
      showToast(parts.join(' · '), failed.length ? 'warning' : 'success')
      if (!failed.length) {
        setImportOpen(false)
        setChecked(new Set())
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Import failed'), 'error')
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="nso-split">
      <div className="nso-pane nso-pane--list">
        <div className="nso-toolbar">
          <input
            className="ns-input"
            type="search"
            placeholder="Filter devices"
            aria-label="Filter devices"
            value={filter}
            onChange={e => setFilter(e.target.value)}
          />
          <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => void load()} disabled={loading}>Refresh</button>
        </div>
        {error && <div className="nso-error" role="alert">{error}</div>}
        {hintMiss && !error && (
          <p className="form-hint form-hint-warning">No NSO device matches “{hintMiss}” by name or address. Pick it from the list.</p>
        )}
        {loading ? (
          <p className="form-hint">Loading devices from NSO…</p>
        ) : devices.length === 0 && !error ? (
          <p className="form-hint">NSO has no devices.</p>
        ) : (
          <div className="nso-table-wrap">
            <table className="nso-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Select all shown devices"
                      checked={allVisibleChecked}
                      onChange={() => setChecked(prev => {
                        const next = new Set(prev)
                        visible.forEach(d => (allVisibleChecked ? next.delete(d.name) : next.add(d.name)))
                        return next
                      })}
                    />
                  </th>
                  <th>Device</th>
                  <th>Address</th>
                  <th>NED</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(d => (
                  <tr key={d.name} className={d.name === activeName ? 'is-active' : undefined}>
                    <td><input type="checkbox" aria-label={`Select ${d.name}`} checked={checked.has(d.name)} onChange={() => toggle(d.name)} /></td>
                    <td>
                      <button className="nso-link" onClick={() => { setActiveName(d.name); setHintMiss(null); setConfig(null) }}>{d.name}</button>
                    </td>
                    <td>{d.address}{d.port ? `:${d.port}` : ''}</td>
                    <td>{d.nedId ?? d.nedType ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="nso-toolbar nso-toolbar--foot">
          <span className="form-hint">{checked.size} selected of {devices.length}</span>
          <button className="ns-btn ns-btn--small" onClick={() => void openImport()} disabled={checked.size === 0 || importOpen}>Import as sessions…</button>
        </div>
        {importOpen && (
          <div className="nso-import">
            <div className="form-group">
              <label htmlFor="nso-import-profile">Credential profile</label>
              <select id="nso-import-profile" className="ns-select" value={profileId} onChange={e => setProfileId(e.target.value)} disabled={importing}>
                {profiles.length === 0 && <option value="">No credential profiles yet</option>}
                {profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <p className="form-hint">NSO does not hand out device passwords, so the sessions log in with this profile.</p>
            </div>
            <div className="form-group">
              <label htmlFor="nso-import-folder">Folder</label>
              <input id="nso-import-folder" className="ns-input" value={folderName} onChange={e => setFolderName(e.target.value)} disabled={importing} placeholder="No folder" />
            </div>
            <div className="nso-actions-bar">
              <button className="ns-btn ns-btn--small ns-btn--primary" onClick={() => void runImport()} disabled={importing || !profileId}>
                {importing ? 'Importing…' : `Import ${checked.size} device${checked.size === 1 ? '' : 's'}`}
              </button>
              <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => setImportOpen(false)} disabled={importing}>Cancel</button>
            </div>
          </div>
        )}
      </div>

      <div className="nso-pane nso-pane--detail">
        {!active ? (
          <p className="form-hint">Choose a device to see what NSO knows about it and run NSO actions on it.</p>
        ) : (
          <>
            <h4 className="nso-detail-title">{active.name}</h4>
            <dl className="nso-facts">
              <dt>Address</dt><dd>{active.address || '—'}{active.port ? `:${active.port}` : ''}</dd>
              <dt>NED</dt><dd>{active.nedId ?? '—'}{active.nedType ? ` (${active.nedType})` : ''}</dd>
              <dt>Authgroup</dt><dd>{active.authgroup ?? '—'}</dd>
              <dt>Admin state</dt><dd>{active.adminState ?? '—'}</dd>
              {active.description && <><dt>Description</dt><dd>{active.description}</dd></>}
            </dl>
            <NsoActionRunner
              key={active.name}
              sourceId={sourceId}
              baseKeypath={nsoDeviceKeypath(active.name)}
              targetLabel={active.name}
              actions={actions}
              pinned={PINNED_DEVICE_ACTIONS}
            />
            <div className="nso-actions-bar">
              <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => void showConfig(active)} disabled={config?.loading}>
                {config?.loading ? 'Reading…' : 'Show config stored in NSO'}
              </button>
            </div>
            {config && config.device === active.name && !config.loading && (
              <div className="nso-output-block">
                <div className="nso-output-title">Configuration in NSO (as of the last sync)</div>
                <pre className="nso-output nso-output--tall" tabIndex={0}>{config.text}</pre>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
