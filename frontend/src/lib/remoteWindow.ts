/**
 * True in a window opened onto a remote agent (the app passes the agent's
 * address in the window URL; see `initializeClient`). Read from the URL so
 * callers need not import the API client.
 */
export function isRemoteAgentWindow(): boolean {
  if (typeof window === 'undefined') return false
  const params = new URLSearchParams(window.location.search)
  return Boolean(params.get('remoteAgentUrl') && params.get('remoteAgentToken'))
}
