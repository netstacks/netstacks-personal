import { getClient } from './client'
import { featureOn } from '../features/store'
import type { FeatureId } from '../features/registry'

export type SearchHitType =
  | 'session' | 'topology' | 'device' | 'mop'
  | 'quick-action' | 'snippet' | 'doc' | 'script' | 'workspace'

const HIT_FEATURES: Partial<Record<SearchHitType, FeatureId>> = {
  topology: 'topology', device: 'topology', mop: 'mops', 'quick-action': 'apis',
  snippet: 'snippets', doc: 'ai', script: 'scripts', workspace: 'workspaces',
}

/** False for a result type whose feature is off (enterprise: the Controller decides). */
export function searchTypeShown(type: SearchHitType): boolean {
  const feature = HIT_FEATURES[type]
  return feature === undefined || featureOn(feature)
}

export interface SearchHit {
  type: SearchHitType
  id: string
  title: string
  subtitle?: string
  score: number
}

/**
 * Global entity search. Returns [] for empty queries and degrades to []
 * on 404 (older agent/controller) or any error, so the Command Center
 * still shows commands.
 */
export async function searchEntities(q: string, signal?: AbortSignal): Promise<SearchHit[]> {
  if (!q.trim()) return []
  try {
    const { data } = await getClient().http.get('/search', {
      params: { q, limit: 30 },
      signal,
    })
    const results = (data?.results ?? []) as SearchHit[]
    // Results of features that are off are left out (Settings → Features).
    return Array.isArray(results) ? results.filter(hit => searchTypeShown(hit.type)) : []
  } catch {
    return []
  }
}
