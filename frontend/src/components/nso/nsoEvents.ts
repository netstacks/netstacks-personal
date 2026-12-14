/** Fired (window-level) to open the Cisco NSO window from anywhere in the app. */
export const NSO_OPEN_EVENT = 'netstacks:open-nso'

export interface NsoOpenRequest {
  /** NSO source to show; the first one when omitted. */
  sourceId?: string
  view?: 'devices' | 'services'
  /** Select the NSO device behind this session (matched by name, then address). */
  device?: { name?: string; host?: string }
}

export function openNso(request: NsoOpenRequest = {}): void {
  window.dispatchEvent(new CustomEvent<NsoOpenRequest>(NSO_OPEN_EVENT, { detail: request }))
}

/** Fired after an NSO server is added, changed or removed in Settings. */
export const NSO_SOURCES_CHANGED_EVENT = 'netstacks:nso-sources-changed'

export function notifyNsoSourcesChanged(): void {
  window.dispatchEvent(new Event(NSO_SOURCES_CHANGED_EVENT))
}
