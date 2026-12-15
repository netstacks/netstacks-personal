import type { SessionSettingsTab } from '../SessionSettingsDialog'

/** Fired (window-level) to open the Cisco NSO tab from anywhere in the app. */
export const NSO_OPEN_EVENT = 'netstacks:open-nso'

export interface NsoOpenRequest {
  /** NSO source to show; the first one when omitted. */
  sourceId?: string
  view?: 'devices' | 'services' | 'explorer'
  /** Select the NSO device behind this session (matched by name, then address). */
  device?: { name?: string; host?: string }
  /** Select this NSO device by its exact name (from a link). */
  deviceName?: string
  /** Services: open this service (keypath) or instance (keypath with keys). */
  servicePath?: string
  /** Services: start an empty create form for `servicePath`. */
  serviceMode?: 'create'
}

export function openNso(request: NsoOpenRequest = {}): void {
  window.dispatchEvent(new CustomEvent<NsoOpenRequest>(NSO_OPEN_EVENT, { detail: request }))
}

/** Fired after an NSO server is added, changed or removed in Settings. */
export const NSO_SOURCES_CHANGED_EVENT = 'netstacks:nso-sources-changed'

export function notifyNsoSourcesChanged(): void {
  window.dispatchEvent(new Event(NSO_SOURCES_CHANGED_EVENT))
}

/** Fired after a session ↔ NSO device link is created, changed or removed. */
export const NSO_LINKS_CHANGED_EVENT = 'netstacks:nso-links-changed'

export function notifyNsoLinksChanged(): void {
  window.dispatchEvent(new Event(NSO_LINKS_CHANGED_EVENT))
}

/** Open a session's OOB console (or its Console settings when none is configured). */
export const OPEN_CONSOLE_EVENT = 'netstacks:open-console'

export function openSessionConsole(sessionId: string): void {
  window.dispatchEvent(new CustomEvent<{ sessionId: string }>(OPEN_CONSOLE_EVENT, { detail: { sessionId } }))
}

/** Open a session's settings dialog, optionally on one tab. */
export const OPEN_SESSION_SETTINGS_EVENT = 'netstacks:open-session-settings'

export function openSessionSettings(sessionId: string, tab?: SessionSettingsTab): void {
  window.dispatchEvent(new CustomEvent<{ sessionId: string; tab?: SessionSettingsTab }>(OPEN_SESSION_SETTINGS_EVENT, { detail: { sessionId, tab } }))
}

/** Fired after a service instance is committed or deleted in the NSO tab. */
export const NSO_SERVICES_CHANGED_EVENT = 'netstacks:nso-services-changed'

export function notifyNsoServicesChanged(): void {
  window.dispatchEvent(new Event(NSO_SERVICES_CHANGED_EVENT))
}
