// Links between NetStacks sessions and Cisco NSO devices (standalone mode).
// One session ↔ at most one device per NSO server, and vice versa; the agent
// enforces that and answers 409 with a message naming the other side.
import { getClient, getCurrentMode } from './client'
import { notifyNsoLinksChanged } from '../components/nso/nsoEvents'

export type NsoLinkMethod = 'manual' | 'import' | 'match'

export interface NsoDeviceLink {
  id: string
  session_id: string
  nso_source_id: string
  /** NSO's list key for /devices/device. */
  nso_device_name: string
  link_method: NsoLinkMethod
  created_at: string
  updated_at: string
}

const NOT_IN_ENTERPRISE = 'Cisco NSO links are not available in enterprise mode'

function apiError(err: unknown, fallback: string): Error {
  const axiosErr = err as { response?: { data?: { error?: string } }; message?: string }
  return new Error(axiosErr.response?.data?.error || axiosErr.message || fallback)
}

export async function listNsoLinks(filter: { sessionId?: string; sourceId?: string } = {}): Promise<NsoDeviceLink[]> {
  if (getCurrentMode() === 'enterprise') return []
  const q = new URLSearchParams()
  if (filter.sessionId) q.set('session_id', filter.sessionId)
  if (filter.sourceId) q.set('source_id', filter.sourceId)
  const qs = q.toString().replace(/\+/g, '%20')
  try {
    const { data } = await getClient().http.get(qs ? `/nso-links?${qs}` : '/nso-links')
    return data
  } catch (err) {
    throw apiError(err, 'Failed to load NSO links')
  }
}

export async function createNsoLink(l: {
  session_id: string; nso_source_id: string; nso_device_name: string; link_method?: NsoLinkMethod
}): Promise<NsoDeviceLink> {
  if (getCurrentMode() === 'enterprise') throw new Error(NOT_IN_ENTERPRISE)
  try {
    const { data } = await getClient().http.post('/nso-links', l)
    notifyNsoLinksChanged()
    return data
  } catch (err) {
    throw apiError(err, 'Failed to link the session to NSO')
  }
}

export async function deleteNsoLink(id: string): Promise<void> {
  if (getCurrentMode() === 'enterprise') throw new Error(NOT_IN_ENTERPRISE)
  try {
    await getClient().http.delete(`/nso-links/${encodeURIComponent(id)}`)
    notifyNsoLinksChanged()
  } catch (err) {
    throw apiError(err, 'Failed to remove the NSO link')
  }
}

/** Set (deviceName) or clear (null) one session's link on one NSO server. */
export async function setSessionNsoLink(
  sessionId: string, sourceId: string, deviceName: string | null, method: NsoLinkMethod = 'manual',
): Promise<NsoDeviceLink | null> {
  if (getCurrentMode() === 'enterprise') throw new Error(NOT_IN_ENTERPRISE)
  try {
    const { data } = await getClient().http.put(`/sessions/${encodeURIComponent(sessionId)}/nso-link`, {
      nso_source_id: sourceId, nso_device_name: deviceName, link_method: method,
    })
    notifyNsoLinksChanged()
    return data ?? null
  } catch (err) {
    throw apiError(err, 'Failed to save the NSO link')
  }
}
