/**
 * The agent refused a request because its feature is off. The HTTP client
 * raises this and the feature store listens, so a window that missed a switch
 * change (it was made in another window) catches up at once. Kept separate
 * from both so neither imports the other.
 */
type Listener = () => void
const listeners = new Set<Listener>()

export function onFeatureDisabled(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function notifyFeatureDisabled(): void {
  for (const l of listeners) l()
}

/** True for the agent's "this feature is turned off" answer. */
export function isFeatureDisabledError(error: unknown): boolean {
  const res = (error as { response?: { status?: number; data?: { code?: string } } } | null)?.response
  return res?.status === 403 && res.data?.code === 'FEATURE_DISABLED'
}
