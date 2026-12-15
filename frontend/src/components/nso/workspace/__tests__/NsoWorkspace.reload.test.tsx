import { it, expect, vi } from 'vitest'
import { render, act } from '@testing-library/react'
import { useEffect, useState } from 'react'
const nso = vi.hoisted(() => ({ listNsoDevices: vi.fn(), testNsoSource: vi.fn(), listNsoSources: vi.fn(), nsoRestconf: vi.fn(), nsoJsonRpc: vi.fn(), nsoDeviceModuleResolver: vi.fn() }))
vi.mock('../../../../api/nso', async (o) => ({ ...(await o<object>()), ...nso }))
vi.mock('../../../../api/nsoLinks', async (o) => ({ ...(await o<object>()), listNsoLinks: vi.fn(async () => []) }))
vi.mock('../../../../api/sessions', async (o) => ({ ...(await o<object>()), listSessions: vi.fn(async () => []) }))
import NsoWorkspace from '../NsoWorkspace'
it('does not reload devices while the parent re-renders', async () => {
  nso.listNsoDevices.mockResolvedValue([{ name: 'r1', address: '1', port: 22, authgroup: null, description: null, nedType: 'cli', nedId: null, nedKey: null, cliProtocol: null, adminState: null }])
  nso.testNsoSource.mockResolvedValue({ success: true, message: '', version: '6.7.2' })
  nso.listNsoSources.mockResolvedValue([{ id: 's', name: 'lab' }])
  function Parent() {
    const [n, setN] = useState(0)
    const [title, setTitle] = useState('')
    useEffect(() => { const t = setInterval(() => setN(x => x + 1), 20); return () => clearInterval(t) }, [])
    return <div data-n={n} data-t={title}><NsoWorkspace sourceId="s" focus={{ section: 'devices', focusSeq: 1 }} onTitleChange={t => setTitle(t)} /></div>
  }
  render(<Parent />)
  await act(async () => { await new Promise(r => setTimeout(r, 800)) })
  expect(nso.listNsoDevices.mock.calls.length).toBeLessThanOrEqual(1)
})
