import { useState } from 'react'
import { nsoDeviceKeypath, runNsoAction, type NsoDevice } from '../../../api/nso'
import { deleteNsoLink, type NsoDeviceLink } from '../../../api/nsoLinks'
import type { NsoDeviceCapabilities } from '../../../lib/nsoDevice'
import { getErrorMessage } from '../../../api/errors'
import { showToast } from '../../Toast'
import { confirmDialog } from '../../ConfirmDialog'
import NsoOutputView, { type NsoOutputResult } from './NsoOutputView'
import { openSessionConsole, openSessionSettings } from '../nsoEvents'
import type { LinkableSession } from './NsoLinkSessionDialog'

interface Props {
  sourceId: string
  device: NsoDevice
  link: NsoDeviceLink | null
  /** The linked session (null when unlinked or the session is gone). */
  session: LinkableSession | null
  /** Unlinked sessions that match this device (for the hint). */
  matchCount: number
  caps: NsoDeviceCapabilities | null
  capsLoading: boolean
  onLink: () => void
  onCreateSession: () => void
}

export function hasNoLiveOrRpc(caps: NsoDeviceCapabilities): boolean {
  return caps.execActions.length === 0 && caps.stateNodes.length === 0 && caps.liveActions.length === 0 && caps.rpcs.length === 0
}

export default function NsoDeviceOverview({ sourceId, device, link, session, matchCount, caps, capsLoading, onLink, onCreateSession }: Props) {
  const unlink = async () => {
    if (!link) return
    try {
      await deleteNsoLink(link.id)
      showToast(`Unlinked ${device.name}`, 'success')
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not remove the link'), 'error')
    }
  }

  const [busy, setBusy] = useState<string | null>(null)
  const [output, setOutput] = useState<{ action: string; device: string; result: NsoOutputResult } | null>(null)

  const runDeviceAction = async (action: 'check-sync' | 'sync-from' | 'compare-config') => {
    if (busy) return
    if (action === 'sync-from') {
      const ok = await confirmDialog({
        title: `Sync from ${device.name}?`,
        body: <>NSO will read the current configuration from <strong>{device.name}</strong> and replace its own copy with it. The device itself is not changed.</>,
        confirmLabel: 'Sync from',
      })
      if (!ok) return
    }
    setBusy(action)
    let result: NsoOutputResult
    try {
      const res = await runNsoAction(sourceId, `${nsoDeviceKeypath(device.name)}/${action}`)
      result = { ok: res.ok, status: res.status, data: res.data, error: res.error }
    } catch (err) {
      result = { ok: false, status: 0, data: null, error: getErrorMessage(err, 'NSO request failed') }
    }
    setOutput({ action, device: device.name, result })
    setBusy(null)
  }

  const admin = device.adminState
  return (
    <div className="nso-overview">
      <div className="nso-overview-head">
        <span className="nso-pane-title">Device</span>
        <span
          className={`nso-badge${admin && admin !== 'unlocked' ? ' nso-badge--warning' : ''}`}
          aria-label={`Admin state: ${admin ?? 'unknown'}`}
          title="NSO admin state"
        >{admin ?? 'unknown'}</span>
        <span className="nso-toolbar-spacer" />
        <button className="ns-btn ns-btn--small" onClick={() => void runDeviceAction('check-sync')} disabled={busy !== null}>{busy === 'check-sync' ? 'Checking…' : 'Check sync'}</button>
        <button className="ns-btn ns-btn--small" onClick={() => void runDeviceAction('compare-config')} disabled={busy !== null}>{busy === 'compare-config' ? 'Comparing…' : 'Compare config'}</button>
        <button className="ns-btn ns-btn--small" title="Replace NSO's copy with the device's configuration" onClick={() => void runDeviceAction('sync-from')} disabled={busy !== null}>{busy === 'sync-from' ? 'Syncing…' : 'Sync from'}</button>
      </div>
      {output && output.device === device.name && (
        <div className="nso-output-block">
          <div className={`nso-output-title${output.result.ok ? '' : ' nso-output-title--error'}`}>{output.action}{output.result.ok ? '' : ' failed'}</div>
          <NsoOutputView result={output.result} />
        </div>
      )}
      <dl className="nso-facts">
        <dt>Address</dt><dd>{device.address || '—'}{device.port ? `:${device.port}` : ''}</dd>
        <dt>NED</dt><dd>{device.nedId ?? '—'}{device.nedType ? ` (${device.nedType})` : ''}</dd>
        <dt>Authgroup</dt><dd>{device.authgroup ?? '—'}</dd>
        {device.description && <><dt>Description</dt><dd>{device.description}</dd></>}
      </dl>

      <section className="nso-card" aria-label="NetStacks session">
        <h4 className="nso-card-title">NetStacks session</h4>
        {link && session ? (
          <>
            <p className="nso-card-line"><strong>{session.name}</strong> <span className="nso-pick-meta">{session.host}</span></p>
            <div className="nso-actions-bar">
              <button
                className="ns-btn ns-btn--small ns-btn--primary"
                onClick={() => window.dispatchEvent(new CustomEvent('netstacks:open-session', { detail: { sessionId: session.id } }))}
              >Open SSH</button>
              <button className="ns-btn ns-btn--small" onClick={() => openSessionConsole(session.id)}>Open Console</button>
              <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => openSessionSettings(session.id)}>Session settings</button>
              <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => void unlink()}>Unlink</button>
            </div>
          </>
        ) : link ? (
          <>
            <p className="form-hint form-hint-warning">The linked session no longer exists.</p>
            <div className="nso-actions-bar">
              <button className="ns-btn ns-btn--small" onClick={onLink}>Link to session…</button>
              <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => void unlink()}>Remove link</button>
            </div>
          </>
        ) : (
          <>
            <p className="form-hint">
              Not linked to a session.{matchCount === 1 ? ' One session matches.' : matchCount > 1 ? ` ${matchCount} sessions match.` : ''}
            </p>
            <div className="nso-actions-bar">
              <button className="ns-btn ns-btn--small ns-btn--primary" onClick={onLink}>Link to session…</button>
              <button className="ns-btn ns-btn--small" onClick={onCreateSession} disabled={!device.address}>Create session</button>
            </div>
          </>
        )}
      </section>

      {capsLoading ? (
        <p className="form-hint">Reading what the device's NED offers…</p>
      ) : caps && hasNoLiveOrRpc(caps) ? (
        <p className="form-hint">This device's NED provides no live commands or RPCs in NSO.</p>
      ) : caps ? (
        <p className="form-hint">
          {caps.execActions.length} live command{caps.execActions.length === 1 ? '' : 's'}, {caps.stateNodes.length} live state table{caps.stateNodes.length === 1 ? '' : 's'}, {caps.rpcs.length} RPC{caps.rpcs.length === 1 ? '' : 's'} from the NED.
        </p>
      ) : null}
    </div>
  )
}
