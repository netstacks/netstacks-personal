import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'
import { useState } from 'react'
import type { NsoDevice } from '../../../api/nso'
import type { Session } from '../../../api/sessions'

const nso = vi.hoisted(() => ({ listNsoSources: vi.fn(), listNsoDevices: vi.fn() }))
const links = vi.hoisted(() => ({ setSessionNsoLink: vi.fn() }))
vi.mock('../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...nso }))
vi.mock('../../../api/nsoLinks', async (orig) => ({ ...(await orig<object>()), ...links }))

import SessionNsoTab, { saveSessionNsoLinks } from '../SessionNsoTab'

const dev = (name: string, address: string): NsoDevice => ({
  name, address, port: 22, authgroup: null, description: null, nedType: 'cli', nedId: null, nedKey: null, cliProtocol: 'ssh', adminState: null,
})
const session = { id: 's1', name: 'edge-1', host: '10.0.0.1' } as Session

function Harness({ initial }: { initial: Record<string, string | null> }) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <SessionNsoTab session={session} value={value} onChange={setValue} />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </>
  )
}
const current = () => JSON.parse(screen.getByTestId('value').textContent ?? '{}')

beforeEach(() => {
  nso.listNsoSources.mockResolvedValue([
    { id: 'a', name: 'lab', api_resource_id: 'r', created_at: '', updated_at: '' },
    { id: 'b', name: 'prod', api_resource_id: 'r', created_at: '', updated_at: '' },
  ])
  nso.listNsoDevices.mockImplementation(async (id: string) => id === 'a'
    ? [dev('edge-1', '10.0.0.1'), dev('core-1', '10.0.0.9')]
    : [dev('EDGE-1', '10.1.0.1'), dev('Edge-1', '10.4.0.1')])
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('SessionNsoTab', () => {
  it('shows one block per NSO server', async () => {
    render(<Harness initial={{}} />)
    expect(await screen.findByRole('group', { name: 'lab' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'prod' })).toBeInTheDocument()
  })

  it('Find match fills a unique match and lists several', async () => {
    render(<Harness initial={{}} />)
    const lab = await screen.findByRole('group', { name: 'lab' })
    fireEvent.click(await within(lab).findByRole('button', { name: 'Find match' }))
    expect(current()).toEqual({ a: 'edge-1' })
    const prod = screen.getByRole('group', { name: 'prod' })
    fireEvent.click(await within(prod).findByRole('button', { name: 'Find match' }))
    expect(within(prod).getByText('2 matches')).toBeInTheDocument()
    expect(current()).toEqual({ a: 'edge-1' })
  })

  it('Clear sets the link to null', async () => {
    render(<Harness initial={{ a: 'core-1' }} />)
    const lab = await screen.findByRole('group', { name: 'lab' })
    fireEvent.click(within(lab).getByRole('button', { name: 'Clear' }))
    expect(current()).toEqual({ a: null })
  })
})

describe('saveSessionNsoLinks', () => {
  it('writes only changed sources, clearing with null', async () => {
    links.setSessionNsoLink.mockResolvedValue(null)
    const failed = await saveSessionNsoLinks('s1', { a: 'core-1', b: 'x' }, { a: null, b: 'x' })
    expect(failed).toEqual([])
    expect(links.setSessionNsoLink).toHaveBeenCalledTimes(1)
    expect(links.setSessionNsoLink).toHaveBeenCalledWith('s1', 'a', null)
  })
})
