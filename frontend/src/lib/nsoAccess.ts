/**
 * Where to reach an NSO server itself: its SSH CLI (ncs_cli) and its Web UI.
 * Both default from the server's API Resource; either can be set on the
 * NSO server in Settings.
 */

/** The SSH CLI port of a stock ncs.conf; only a default, settable per server. */
export const NSO_DEFAULT_CLI_PORT = 2024

export interface NsoAccessSettings {
  cli_host?: string | null
  cli_port?: number | null
  cli_profile_id?: string | null
  webui_url?: string | null
}

export interface NsoAccess {
  cli: { host: string; port: number; profileId: string | null } | null
  webui: string | null
}

const httpUrl = (u: string | null | undefined): URL | null => {
  if (!u?.trim()) return null
  try {
    const url = new URL(u.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

export function nsoAccess(source: NsoAccessSettings, resourceBaseUrl: string | null | undefined): NsoAccess {
  const base = httpUrl(resourceBaseUrl)
  const host = source.cli_host?.trim() || base?.hostname || ''
  const own = httpUrl(source.webui_url)
  return {
    cli: host ? { host, port: source.cli_port && source.cli_port > 0 ? source.cli_port : NSO_DEFAULT_CLI_PORT, profileId: source.cli_profile_id || null } : null,
    webui: own ? source.webui_url!.trim() : base ? `${base.origin}/` : null,
  }
}
