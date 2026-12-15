import { useEffect, useState } from 'react'
import { nsoDeviceKeypath, nsoDeviceModuleResolver, nsoJsonRpc, type NsoDevice, type NsoJsonRpcResult } from '../../../api/nso'
import { discoverDeviceCapabilities, type NsoDeviceCapabilities } from '../../../lib/nsoDevice'
import type { NsoSchemaResult } from '../../../lib/nsoSchema'
import { getErrorMessage } from '../../../api/errors'

export interface NsoDeviceModel {
  loading: boolean
  error: string | null
  caps: NsoDeviceCapabilities | null
  /** Maps a YANG prefix to the RESTCONF module name (NED modules included). */
  moduleOf: ((p: string) => string) | null
}

const schemaParams = (path: string, levels: number) => ({ path, levels, insert_values: false, evaluate_when_entries: false })

function partOf(r: NsoJsonRpcResult | undefined): NsoSchemaResult | null {
  if (!r || !r.ok || !r.result) return null
  const s = r.result as NsoSchemaResult
  return s.data ? s : null
}

/**
 * Read what one device offers: its own actions, the NED's live-status
 * (exec commands and state) and RPCs. One JSON-RPC batch; a part that fails
 * (CLI NEDs have no rpc tree) is just absent.
 */
export async function loadNsoDeviceModel(sourceId: string, device: NsoDevice): Promise<NsoDeviceModel> {
  const kp = nsoDeviceKeypath(device.name)
  try {
    const results = await nsoJsonRpc(sourceId, [
      { method: 'get_schema', params: schemaParams(kp, 1) },
      { method: 'get_schema', params: schemaParams(`${kp}/live-status`, 3) },
      // levels 2: the rpc-<x> containers plus the action names inside them.
      { method: 'get_schema', params: schemaParams(`${kp}/rpc`, 2) },
    ])
    const [deviceSchema, liveStatus, rpc] = [partOf(results[0]), partOf(results[1]), partOf(results[2])]
    const caps = discoverDeviceCapabilities(kp, { device: deviceSchema, liveStatus, rpc })
    const moduleOf = await nsoDeviceModuleResolver(sourceId, device.nedKey, [deviceSchema, liveStatus, rpc])
    return { loading: false, error: null, caps, moduleOf }
  } catch (err) {
    return { loading: false, error: getErrorMessage(err, 'Could not read what this device offers from NSO'), caps: null, moduleOf: null }
  }
}

// Per-device cache, cleared when the tab refreshes (a new refreshSeq).
const cache = new Map<string, Promise<NsoDeviceModel>>()
let cacheSeq = -1

export function useNsoDeviceModel(sourceId: string, device: NsoDevice | null, refreshSeq: number): NsoDeviceModel {
  const [model, setModel] = useState<NsoDeviceModel>({ loading: !!device, error: null, caps: null, moduleOf: null })
  const name = device?.name ?? null

  useEffect(() => {
    if (!device) {
      setModel({ loading: false, error: null, caps: null, moduleOf: null })
      return
    }
    if (refreshSeq !== cacheSeq) {
      cache.clear()
      cacheSeq = refreshSeq
    }
    const key = `${sourceId}\n${device.name}`
    let p = cache.get(key)
    if (!p) {
      p = loadNsoDeviceModel(sourceId, device)
      cache.set(key, p)
      void p.then(m => { if (m.error) cache.delete(key) })
    }
    let cancelled = false
    setModel({ loading: true, error: null, caps: null, moduleOf: null })
    void p.then(m => { if (!cancelled) setModel(m) })
    return () => { cancelled = true }
    // The device object is re-created on every list load; its name identifies it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceId, name, refreshSeq])

  return model
}
