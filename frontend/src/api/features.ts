import { getClient } from './client'
import { allFeatures, type FeatureId, type FeatureValues } from '../features/registry'

interface FeatureListResponse { features: { id: string; enabled: boolean }[] }

function toValues(body: FeatureListResponse): FeatureValues {
  const values = allFeatures(false)
  for (const f of body.features ?? []) {
    if (f.id in values) values[f.id as FeatureId] = f.enabled === true
  }
  return values
}

/** The switches as the agent holds them. */
export async function getFeatures(): Promise<FeatureValues> {
  const { data } = await getClient().http.get<FeatureListResponse>('/features')
  return toValues(data)
}

export type SetFeatureResult =
  | { ok: true; values: FeatureValues }
  /** Work is in progress; ask the user, then repeat with `force`. */
  | { ok: false; code: 'FEATURE_BUSY'; running: string[] }
  /** Cannot be switched off right now, forced or not. */
  | { ok: false; code: 'FEATURE_IN_USE'; message: string }

export async function setFeature(id: FeatureId, enabled: boolean, force = false): Promise<SetFeatureResult> {
  try {
    const { data } = await getClient().http.put<FeatureListResponse>(`/features/${id}`, { enabled, force })
    return { ok: true, values: toValues(data) }
  } catch (err) {
    const res = (err as { response?: { status?: number; data?: { code?: string; running?: string[]; error?: string } } }).response
    if (res?.status === 409 && res.data?.code === 'FEATURE_BUSY') {
      return { ok: false, code: 'FEATURE_BUSY', running: res.data.running ?? [] }
    }
    if (res?.status === 409 && res.data?.code === 'FEATURE_IN_USE') {
      return { ok: false, code: 'FEATURE_IN_USE', message: res.data.error ?? 'This feature is in use' }
    }
    throw err
  }
}
