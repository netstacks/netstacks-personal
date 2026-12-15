import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('../../../../api/client', () => ({ getClient: () => ({ http }), getCurrentMode: () => 'standalone' }))
vi.mock('@monaco-editor/react', () => ({
  default: ({ value, language, options }: { value: string; language: string; options: { readOnly?: boolean; wordWrap?: string } }) => (
    <textarea data-testid="code" data-language={language} data-wrap={options.wordWrap} readOnly={options.readOnly} value={value} onChange={() => {}} />
  ),
}))

import NsoConfigPanel from '../NsoConfigPanel'
import type { NsoDevice } from '../../../../api/nso'

const device: NsoDevice = {
  name: 'junos-1', address: '10.0.0.3', port: 830, authgroup: 'default', description: null, nedType: 'netconf',
  nedId: 'juniper-junos-nc-4.19', nedKey: 'juniper-junos-nc-4.19:juniper-junos-nc-4.19', cliProtocol: null, adminState: 'unlocked',
}
const CLI = 'devices {\n    device junos-1 {\n        config {\n            configuration {\n                system {\n                    host-name junos-1;\n                }\n            }\n        }\n    }\n}\n'
const JSON_DATA = { 'tailf-ncs:devices': { device: [{ name: 'junos-1', config: { 'junos:configuration': { system: { 'host-name': 'junos-1' } } } }] } }
const XML = '<config xmlns="http://tail-f.com/ns/config/1.0"><devices xmlns="http://tail-f.com/ns/ncs"><device><name>junos-1</name></device></devices></config>'

const requests = () => http.post.mock.calls.filter(c => String(c[0]).endsWith('/jsonrpc')).map(c => (c[1] as { calls: { params: { result_as: string } }[] }).calls[0].params.result_as)
const code = () => screen.getByTestId('code') as HTMLTextAreaElement
const choose = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))

beforeEach(() => {
  localStorage.clear()
  http.post.mockReset()
  http.post.mockImplementation(async (_url: string, body: { calls: { params: { result_as: string } }[] }) => {
    const as = body.calls[0].params.result_as
    const result = as === 'json' ? { data: JSON_DATA } : { config: as === 'xml' ? XML : CLI }
    return { data: { results: [{ ok: true, result, error: null }] } }
  })
})
afterEach(() => cleanup())

describe('NsoConfigPanel', () => {
  it('opens in Set view by default', async () => {
    render(<NsoConfigPanel sourceId="src1" device={device} />)
    await waitFor(() => expect(code().value).toBe('set system host-name junos-1'))
    expect(screen.getByRole('radio', { name: 'Set' })).toBeChecked()
  })

  it('shows the stored CLI config read-only, with CLI highlighting', async () => {
    render(<NsoConfigPanel sourceId="src1" device={device} />)
    await waitFor(() => expect(code().value).toContain('host-name'))
    choose('CLI')
    await waitFor(() => expect(code().value).toContain('host-name junos-1;'))
    expect(code()).toHaveAttribute('data-language', 'netcli')
    expect(code().readOnly).toBe(true)
    expect(requests()).toEqual(['cli'])
  })

  it('Set shows set commands without the NSO wrapper, from the same CLI read', async () => {
    render(<NsoConfigPanel sourceId="src1" device={device} />)
    await waitFor(() => expect(code().value).toContain('host-name'))
    choose('Set')
    await waitFor(() => expect(code().value).toBe('set system host-name junos-1'))
    expect(requests()).toEqual(['cli'])
  })

  it('JSON is pretty-printed and shows only the device configuration', async () => {
    render(<NsoConfigPanel sourceId="src1" device={device} />)
    await waitFor(() => expect(code().value).toContain('host-name'))
    choose('JSON')
    await waitFor(() => expect(code()).toHaveAttribute('data-language', 'json'))
    expect(code().value).toBe(JSON.stringify({ 'junos:configuration': { system: { 'host-name': 'junos-1' } } }, null, 2))
  })

  it('XML is formatted with the docs formatter', async () => {
    render(<NsoConfigPanel sourceId="src1" device={device} />)
    await waitFor(() => expect(code().value).toContain('host-name'))
    choose('XML')
    await waitFor(() => expect(code()).toHaveAttribute('data-language', 'xml'))
    expect(code().value.split('\n').length).toBeGreaterThan(4)
    expect(code().value).toContain('    <device>')
  })

  it('remembers the chosen view and can wrap long lines', async () => {
    render(<NsoConfigPanel sourceId="src1" device={device} />)
    await waitFor(() => expect(code().value).toContain('host-name'))
    choose('Set')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Wrap lines' }))
    expect(code()).toHaveAttribute('data-wrap', 'on')
    cleanup()
    render(<NsoConfigPanel sourceId="src1" device={device} />)
    await waitFor(() => expect(code().value).toBe('set system host-name junos-1'))
    expect(screen.getByRole('radio', { name: 'Set' })).toBeChecked()
  })
})
