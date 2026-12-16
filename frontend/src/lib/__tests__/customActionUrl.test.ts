import { describe, it, expect, vi } from 'vitest'
import { resolveActionUrl, urlTemplateLookups } from '../customActionUrl'

const netboxIp = { 'assigned_object.device.name': 'r1', _meta: { fields: [] }, _raw: { id: 42, display_url: 'https://nb.example/ipam/ip-addresses/42/', vrf: { name: 'MGMT' } } }

describe('urlTemplateLookups', () => {
  it('lists the enrichment fields a template reads, once each', () => {
    expect(urlTemplateLookups('{netbox_ip.display_url}')).toEqual([{ source: 'netbox_ip', path: 'display_url' }])
    expect(urlTemplateLookups('https://x/{value}/{netbox_ip.id}?v={netbox_ip.vrf.name}&i={netbox_ip.id}'))
      .toEqual([{ source: 'netbox_ip', path: 'id' }, { source: 'netbox_ip', path: 'vrf.name' }])
    expect(urlTemplateLookups('https://x/search/?q={value}')).toEqual([])
  })
})

describe('resolveActionUrl', () => {
  it('fills {value} URL-encoded without any lookup', async () => {
    const lookup = vi.fn()
    expect(await resolveActionUrl('https://nb.example/search/?q={value}', '10.0.0.1/24', lookup))
      .toEqual({ url: 'https://nb.example/search/?q=10.0.0.1%2F24' })
    expect(lookup).not.toHaveBeenCalled()
  })

  it('opens the object the hover lookup found, looking each source up once', async () => {
    const lookup = vi.fn(async () => netboxIp)
    expect(await resolveActionUrl('{netbox_ip.display_url}', '10.0.0.1', lookup)).toEqual({ url: 'https://nb.example/ipam/ip-addresses/42/' })
    expect(await resolveActionUrl('https://nb.example/ipam/ip-addresses/{netbox_ip.id}/?vrf={netbox_ip.vrf.name}', '10.0.0.1', lookup))
      .toEqual({ url: 'https://nb.example/ipam/ip-addresses/42/?vrf=MGMT' })
    expect(lookup).toHaveBeenCalledTimes(2)
    expect(lookup).toHaveBeenCalledWith('netbox_ip', '10.0.0.1')
  })

  it('also reads a picked field when the source keeps no raw object', async () => {
    const lookup = vi.fn(async () => ({ id: 7 }))
    expect(await resolveActionUrl('https://x/{src.id}', 'a', lookup)).toEqual({ url: 'https://x/7' })
  })

  it('says what was not found instead of opening a broken link', async () => {
    expect(await resolveActionUrl('{netbox_ip.display_url}', '10.9.9.9', async () => null))
      .toEqual({ error: 'netbox_ip found nothing for 10.9.9.9' })
    expect(await resolveActionUrl('https://x/{netbox_ip.nope}', '10.0.0.1', async () => netboxIp))
      .toEqual({ error: 'netbox_ip has no "nope" for 10.0.0.1' })
    expect(await resolveActionUrl('https://x/{netbox_ip.id}', 'a', async () => { throw new Error('NetBox down') }))
      .toEqual({ error: 'netbox_ip lookup failed: NetBox down' })
  })

  it('only opens http(s) links', async () => {
    expect(await resolveActionUrl('file:///etc/{value}', 'passwd', vi.fn())).toEqual({ error: 'Only http(s) links can be opened' })
    expect(await resolveActionUrl('{x.u}', 'a', async () => ({ u: 'javascript:alert(1)' }))).toEqual({ error: 'Only http(s) links can be opened' })
  })
})
