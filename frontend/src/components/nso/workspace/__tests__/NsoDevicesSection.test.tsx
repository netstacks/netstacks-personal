import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import type { NsoDevice } from '../../../../api/nso'

const nso = vi.hoisted(() => ({
  listNsoDevices: vi.fn(),
  nsoJsonRpc: vi.fn(),
  nsoDeviceModuleResolver: vi.fn(),
  getNsoModel: vi.fn(),
}))
const links = vi.hoisted(() => ({ listNsoLinks: vi.fn(), createNsoLink: vi.fn(), deleteNsoLink: vi.fn(), setSessionNsoLink: vi.fn() }))
const sessions = vi.hoisted(() => ({ listSessions: vi.fn() }))
vi.mock('../../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...nso }))
vi.mock('../../../../api/nsoLinks', async (orig) => ({ ...(await orig<object>()), ...links }))
vi.mock('../../../../api/sessions', async (orig) => ({ ...(await orig<object>()), ...sessions }))

import NsoDevicesSection from '../NsoDevicesSection'
import { clearNsoViewCache } from '../../nsoViewCache'

const dev = (name: string, address: string): NsoDevice => ({
  name, address, port: 22, authgroup: 'default', description: null, nedType: 'cli', nedId: 'cisco-iosxr-cli-7.76',
  nedKey: 'cisco-iosxr-cli-7.76:cisco-iosxr-cli-7.76', cliProtocol: 'ssh', adminState: 'unlocked',
})
const sess = (id: string, name: string, host: string) => ({ id, name, host })
const link = (session_id: string, nso_device_name: string) => ({
  id: `l-${session_id}`, session_id, nso_source_id: 'src1', nso_device_name, link_method: 'manual', created_at: '', updated_at: '',
})
// A device schema with only device actions: no live-status exec, no state, no RPCs.
const emptyCaps = [
  { ok: true, result: { meta: { keypath: '/ncs:devices/device{r1}' }, data: { kind: 'list', children: [] } }, error: null },
  { ok: false, result: null, error: 'not found' },
  { ok: false, result: null, error: 'not found' },
]

const events: { type: string; detail: unknown }[] = []
const record = (e: Event) => events.push({ type: e.type, detail: (e as CustomEvent).detail })

beforeEach(() => {
  clearNsoViewCache()
  events.length = 0
  window.addEventListener('netstacks:open-session', record)
  window.addEventListener('netstacks:open-console', record)
  nso.listNsoDevices.mockResolvedValue([dev('r1', '10.0.0.1'), dev('r2', '10.0.0.2')])
  nso.nsoJsonRpc.mockResolvedValue(emptyCaps)
  nso.nsoDeviceModuleResolver.mockResolvedValue((p: string) => p)
  nso.getNsoModel.mockResolvedValue({ schema: { data: { kind: 'list', children: [] } }, instances: null })
  links.listNsoLinks.mockResolvedValue([link('s1', 'r1')])
  sessions.listSessions.mockResolvedValue([sess('s1', 'Router One', '10.0.0.1'), sess('s2', 'r2', '10.9.9.9'), sess('s3', 'R2', '10.0.0.2')])
})

afterEach(() => {
  window.removeEventListener('netstacks:open-session', record)
  window.removeEventListener('netstacks:open-console', record)
  cleanup()
  vi.clearAllMocks()
})

const row = async (name: string) => (await screen.findByRole('button', { name: new RegExp(`^${name}\\b`) })).closest('[data-device-row]') as HTMLElement

describe('NsoDevicesSection', () => {
  it('shows the linked session as a badge on the device row', async () => {
    render(<NsoDevicesSection sourceId="src1" refreshSeq={0} />)
    expect(within(await row('r1')).getByText('Router One')).toBeInTheDocument()
    expect(within(await row('r2')).queryByText('Router One')).not.toBeInTheDocument()
  })

  it('groups links to devices NSO no longer has', async () => {
    links.listNsoLinks.mockResolvedValue([link('s1', 'r1'), link('s2', 'gone-1')])
    render(<NsoDevicesSection sourceId="src1" refreshSeq={0} />)
    const group = await screen.findByRole('group', { name: 'Linked, missing in NSO' })
    expect(within(group).getByText('gone-1')).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: /Remove/ })).toBeInTheDocument()
  })

  it('Open SSH and Open Console target the linked session', async () => {
    render(<NsoDevicesSection sourceId="src1" refreshSeq={0} focusDevice="r1" focusSeq={1} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open SSH' }))
    expect(events.at(-1)).toEqual({ type: 'netstacks:open-session', detail: { sessionId: 's1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Open Console' }))
    expect(events.at(-1)).toEqual({ type: 'netstacks:open-console', detail: { sessionId: 's1' } })
  })

  it('auto-link leaves an ambiguous device unchecked and says how many sessions match', async () => {
    render(<NsoDevicesSection sourceId="src1" refreshSeq={0} />)
    await row('r2')
    fireEvent.click(screen.getByRole('button', { name: /Auto-link all/ }))
    const dialog = await screen.findByRole('dialog')
    const r2 = within(dialog).getByRole('checkbox', { name: 'Link r2' })
    expect(r2).not.toBeChecked()
    expect(within(dialog).getByText('2 matches')).toBeInTheDocument()
  })

  it('hides the Live tab when the NED offers no live commands or state', async () => {
    render(<NsoDevicesSection sourceId="src1" refreshSeq={0} focusDevice="r1" focusSeq={1} />)
    await screen.findByRole('tab', { name: 'Overview' })
    await waitFor(() => expect(screen.getByText(/provides no live commands or RPCs/)).toBeInTheDocument())
    expect(screen.queryByRole('tab', { name: 'Live' })).not.toBeInTheDocument()
  })

  it('keeps the chosen device on refresh instead of re-applying an old focus', async () => {
    const { rerender } = render(<NsoDevicesSection sourceId="src1" refreshSeq={0} focusDevice="r1" focusSeq={1} />)
    await screen.findByRole('heading', { name: 'r1' })
    fireEvent.click(await screen.findByRole('button', { name: /^r2\b/ }))
    await screen.findByRole('heading', { name: 'r2' })
    rerender(<NsoDevicesSection sourceId="src1" refreshSeq={1} focusDevice="r1" focusSeq={1} />)
    await waitFor(() => expect(nso.listNsoDevices).toHaveBeenCalledTimes(2))
    await screen.findByRole('button', { name: /^r2\b/ })
    expect(screen.getByRole('heading', { name: 'r2' })).toBeInTheDocument()
  })

  it('reloads links when sessions change (a deleted session takes its link with it)', async () => {
    render(<NsoDevicesSection sourceId="src1" refreshSeq={0} />)
    await row('r1')
    links.listNsoLinks.mockResolvedValue([])
    window.dispatchEvent(new Event('sessions-changed'))
    await waitFor(() => expect(within(screen.getByRole('button', { name: /^r1\b/ }).closest('[data-device-row]') as HTMLElement).queryByText('Router One')).not.toBeInTheDocument())
  })

  it('says how many devices match an ambiguous session instead of "no match"', async () => {
    nso.listNsoDevices.mockResolvedValue([dev('a1', '10.0.0.5'), dev('a2', '10.0.0.5'), dev('r3', '10.0.0.3')])
    render(<NsoDevicesSection sourceId="src1" refreshSeq={0} deviceHint={{ name: 'zz', host: '10.0.0.5' }} focusSeq={1} />)
    expect(await screen.findByText(/2 NSO devices match/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^r3\b/ })).not.toBeInTheDocument()
  })

  it('list and detail are split by a resizable divider', async () => {
    render(<NsoDevicesSection sourceId="src1" refreshSeq={0} />)
    await row('r1')
    expect(screen.getByRole('separator', { name: 'Resize panes' })).toBeInTheDocument()
  })

  it('counts matches and selections separately', async () => {
    render(<NsoDevicesSection sourceId="src1" refreshSeq={0} />)
    await row('r1')
    expect(screen.getByText('2 devices')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter devices' }), { target: { value: 'r1' } })
    expect(screen.getByText('1 of 2 devices')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select r1' }))
    expect(screen.getByText('1 of 2 devices · 1 selected')).toBeInTheDocument()
  })

  it('arrow keys move through the device list', async () => {
    render(<NsoDevicesSection sourceId="src1" refreshSeq={0} />)
    const first = await screen.findByRole('button', { name: /^r1\b/ })
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(await screen.findByRole('heading', { name: 'r2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^r2\b/ })).toHaveFocus()
    fireEvent.keyDown(screen.getByRole('button', { name: /^r2\b/ }), { key: 'ArrowUp' })
    expect(await screen.findByRole('heading', { name: 'r1' })).toBeInTheDocument()
  })

  describe('with a large device list', () => {
    const many = Array.from({ length: 500 }, (_, i) => dev(`dev-${String(i + 1).padStart(3, '0')}`, `198.51.100.${(i % 250) + 1}`))

    beforeEach(() => {
      // jsdom has no layout: give the scroll element a 600px viewport so the virtualizer renders a window.
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(500 * 34)
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(340)
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, top: 0, left: 0, right: 340, bottom: 600, width: 340, height: 600, toJSON: () => ({}) })
      // ...and a scrollTo that moves the viewport, as a browser would.
      Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
        configurable: true,
        value(this: HTMLElement, opts: { top: number }) {
          Object.defineProperty(this, 'scrollTop', { value: opts.top, configurable: true })
          this.dispatchEvent(new Event('scroll'))
        },
      })
      nso.listNsoDevices.mockResolvedValue(many)
      links.listNsoLinks.mockResolvedValue([])
    })
    afterEach(() => {
      vi.restoreAllMocks()
      delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo
    })

    it('renders only a window of rows, and End selects the last device', async () => {
      render(<NsoDevicesSection sourceId="src1" refreshSeq={0} />)
      const first = await screen.findByRole('button', { name: /^dev-001\b/ })
      expect(document.querySelectorAll('[data-device-row]').length).toBeLessThan(100)
      expect(screen.getByText('500 devices')).toBeInTheDocument()
      first.focus()
      fireEvent.keyDown(first, { key: 'End' })
      expect(await screen.findByRole('heading', { name: 'dev-500' })).toBeInTheDocument()
      await waitFor(() => expect(screen.getByRole('button', { name: /^dev-500\b/ })).toHaveAttribute('aria-current', 'true'))
      expect(document.querySelectorAll('[data-device-row]').length).toBeLessThan(100)
    })

    it('keeps group headers in the virtual list', async () => {
      render(<NsoDevicesSection sourceId="src1" refreshSeq={0} />)
      await screen.findByRole('button', { name: /^dev-001\b/ })
      fireEvent.change(screen.getByRole('combobox', { name: 'Group devices by' }), { target: { value: 'ned' } })
      expect(await screen.findByText('cisco-iosxr-cli-7.76')).toBeInTheDocument()
      expect(document.querySelectorAll('[data-device-row]').length).toBeLessThan(100)
    })
  })
})
