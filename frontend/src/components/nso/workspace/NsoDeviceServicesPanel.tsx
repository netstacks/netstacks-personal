import { useEffect, useMemo, useState } from 'react'
import { getNsoDeviceConfigMeta } from '../../../api/nso'
import { getErrorMessage } from '../../../api/errors'
import { metaServices } from '../../../lib/nsoServiceOverlay'
import { instanceIdToKeypath, splitInstanceKeypath } from '../../../lib/nsoSchema'
import { openNso } from '../nsoEvents'

interface Props {
  sourceId: string
  /** The device, to look in its configuration when the service-list is empty. */
  device?: string
  /** NSO's service-list for the device: instance-identifiers of the services that configure it. */
  services: string[]
  /** Show the configuration a service owns on this device (the Config view's service overlay). */
  onShowInConfig?: (serviceId: string) => void
}

/** The service instances that configure this device, grouped by service. */
export default function NsoDeviceServicesPanel({ sourceId, device, services: listed, onShowInConfig }: Props) {
  // NSO's service-list can be empty while the configuration still carries
  // backpointers (seen on NSO 6.x); then the services can be read from there.
  const [scan, setScan] = useState<{ loading: boolean; found: string[] | null; error: string | null }>({ loading: false, found: null, error: null })
  useEffect(() => { setScan({ loading: false, found: null, error: null }) }, [sourceId, device])
  const fromConfig = listed.length === 0 && !!scan.found?.length
  const services = fromConfig ? scan.found! : listed
  const lookInConfig = () => {
    if (!device) return
    setScan({ loading: true, found: null, error: null })
    getNsoDeviceConfigMeta(sourceId, device)
      .then(meta => setScan({ loading: false, found: metaServices(meta), error: null }))
      .catch(err => setScan({ loading: false, found: null, error: getErrorMessage(err, 'Could not read the configuration') }))
  }
  const groups = useMemo(() => {
    const by = new Map<string, { id: string; keypath: string; label: string }[]>()
    for (const id of services) {
      const keypath = instanceIdToKeypath(id)
      const { base, keys } = splitInstanceKeypath(keypath)
      const label = keys ? keys.join(' ') : keypath
      by.set(base, [...(by.get(base) ?? []), { id, keypath, label }])
    }
    return [...by.entries()]
      .map(([base, items]) => ({ base, name: base.split('/').pop()!.split(':').pop()!, items: items.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })) }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [services])

  if (services.length === 0) {
    return (
      <div className="nso-device-services">
        {scan.found ? (
          <p className="form-hint">No NSO service owns any of this device's configuration. Everything in it was set outside NSO's services.</p>
        ) : (
          <>
            <p className="form-hint">NSO's service list for this device is empty. Services can still own parts of its configuration; NSO records that on the configuration itself.</p>
            {device && (
              <div>
                <button className="ns-btn ns-btn--small" onClick={lookInConfig} disabled={scan.loading}>{scan.loading ? 'Reading the configuration…' : 'Look in the configuration'}</button>
              </div>
            )}
          </>
        )}
        {scan.error && <div className="nso-error" role="alert">{scan.error}</div>}
      </div>
    )
  }

  return (
    <div className="nso-device-services">
      <p className="form-hint">
        Part of {services.length} service instance{services.length === 1 ? '' : 's'} across {groups.length} service{groups.length === 1 ? '' : 's'}{fromConfig ? ", found from the configuration's ownership data (NSO's service list for the device is empty)" : ''}.
        {onShowInConfig && ' Use “Config” to see which lines each one owns.'}
      </p>
      {groups.map(g => (
        <section key={g.base} className="nso-device-services-group" role="group" aria-label={`${g.name} (${g.base})`}>
          <header className="nso-device-services-head">
            <strong>{g.name}</strong>
            <span className="nso-device-services-count">{g.items.length}</span>
            <code className="nso-device-services-path" title={g.base}>{g.base}</code>
          </header>
          <ul className="nso-device-services-items">
            {g.items.map(it => (
              <li key={it.id} className="nso-device-services-item">
                <button className="nso-chip" title={it.keypath} onClick={() => openNso({ sourceId, view: 'services', servicePath: it.keypath })}>{it.label}</button>
                {onShowInConfig && (
                  <button className="ns-btn ns-btn--small ns-btn--ghost" aria-label={`Show ${it.label} in config`} title="Highlight the configuration this instance owns on the device" onClick={() => onShowInConfig(it.id)}>In config</button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
