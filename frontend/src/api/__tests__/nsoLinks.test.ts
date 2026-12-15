import { describe, expect, it, vi, beforeEach } from 'vitest'

const http = { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }
vi.mock('../client', () => ({ getClient: () => ({ http }), getCurrentMode: () => 'standalone' }))

import { createNsoLink, deleteNsoLink, listNsoLinks, setSessionNsoLink, type NsoDeviceLink } from '../nsoLinks'
import { NSO_LINKS_CHANGED_EVENT } from '../../components/nso/nsoEvents'

const link: NsoDeviceLink = {
  id: 'l1', session_id: 's1', nso_source_id: 'src', nso_device_name: 'pe1', link_method: 'manual',
  created_at: '2026-12-14T00:00:00Z', updated_at: '2026-12-14T00:00:00Z',
}

beforeEach(() => {
  Object.values(http).forEach(f => f.mockReset())
})

function countChanges(): { count: () => number; stop: () => void } {
  let n = 0
  const on = () => { n++ }
  window.addEventListener(NSO_LINKS_CHANGED_EVENT, on)
  return { count: () => n, stop: () => window.removeEventListener(NSO_LINKS_CHANGED_EVENT, on) }
}

describe('nso links client', () => {
  it('lists with session and source filters', async () => {
    http.get.mockResolvedValue({ data: [link] })
    expect(await listNsoLinks({ sessionId: 's 1', sourceId: 'src' })).toEqual([link])
    expect(http.get).toHaveBeenCalledWith('/nso-links?session_id=s%201&source_id=src')
    await listNsoLinks()
    expect(http.get).toHaveBeenLastCalledWith('/nso-links')
  })

  it('clears a session link with a null device and returns null', async () => {
    http.put.mockResolvedValue({ data: null })
    const changes = countChanges()
    expect(await setSessionNsoLink('s1', 'src', null)).toBeNull()
    expect(http.put).toHaveBeenCalledWith('/sessions/s1/nso-link', { nso_source_id: 'src', nso_device_name: null, link_method: 'manual' })
    expect(changes.count()).toBe(1)
    changes.stop()
  })

  it('passes the agent conflict message through', async () => {
    http.post.mockRejectedValue({ response: { status: 409, data: { error: "NSO device 'pe1' is already linked to session 'edge-1'", code: 'CONFLICT' } } })
    await expect(createNsoLink({ session_id: 's2', nso_source_id: 'src', nso_device_name: 'pe1' }))
      .rejects.toThrow("NSO device 'pe1' is already linked to session 'edge-1'")
  })

  it('announces creates and deletes', async () => {
    http.post.mockResolvedValue({ data: link })
    http.delete.mockResolvedValue({ data: null })
    const changes = countChanges()
    await createNsoLink({ session_id: 's1', nso_source_id: 'src', nso_device_name: 'pe1', link_method: 'import' })
    expect(http.post).toHaveBeenCalledWith('/nso-links', { session_id: 's1', nso_source_id: 'src', nso_device_name: 'pe1', link_method: 'import' })
    await deleteNsoLink('l1')
    expect(http.delete).toHaveBeenCalledWith('/nso-links/l1')
    expect(changes.count()).toBe(2)
    changes.stop()
  })
})
