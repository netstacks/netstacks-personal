import { describe, it, expect } from 'vitest'
import { nsoAccess, NSO_DEFAULT_CLI_PORT } from '../nsoAccess'

const src = { cli_host: null, cli_port: null, cli_profile_id: null, webui_url: null }

describe('nsoAccess', () => {
  it('derives the CLI host and Web UI from the API resource when unset', () => {
    expect(nsoAccess(src, 'https://nso.example.net:8888/restconf')).toEqual({
      cli: { host: 'nso.example.net', port: NSO_DEFAULT_CLI_PORT, profileId: null },
      webui: 'https://nso.example.net:8888/',
    })
  })
  it('uses the values set on the NSO server', () => {
    expect(nsoAccess({ cli_host: '192.0.2.10', cli_port: 22, cli_profile_id: 'p1', webui_url: 'https://webui.example.net' }, 'http://nso:8080')).toEqual({
      cli: { host: '192.0.2.10', port: 22, profileId: 'p1' },
      webui: 'https://webui.example.net',
    })
  })
  it('has no targets without a usable URL or host', () => {
    expect(nsoAccess(src, '')).toEqual({ cli: null, webui: null })
    expect(nsoAccess(src, 'not a url').cli).toBeNull()
  })
  it('keeps the derived Web UI on http(s) only', () => {
    expect(nsoAccess({ ...src, webui_url: 'javascript:alert(1)' }, 'http://nso:8080').webui).toBe('http://nso:8080/')
  })
})
