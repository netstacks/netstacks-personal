import { beforeEach, describe, expect, it, vi } from 'vitest'

const http = {
  get: vi.fn(),
  post: vi.fn(),
}

vi.mock('../client', () => ({
  getClient: () => ({ http }),
  getCurrentMode: () => 'standalone',
}))

import { snmpTryInterfaceStats, formatSnmpValue } from '../snmp'

describe('snmpTryInterfaceStats', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('uses a client timeout above the agent worst case (~20 s)', async () => {
    http.post.mockResolvedValueOnce({ data: {} })

    await snmpTryInterfaceStats({ host: '10.0.0.1', profileId: 'p1', interfaceName: 'Gi0/1' })

    const config = http.post.mock.calls[0][2] as { timeout: number }
    expect(config.timeout).toBeGreaterThan(20000)
  })

  it('does not append "(undefined)" when the request times out with no response', async () => {
    http.post.mockRejectedValueOnce(Object.assign(new Error('timeout of 25000ms exceeded'), { code: 'ECONNABORTED' }))

    const err = await snmpTryInterfaceStats({ host: '10.0.0.1', profileId: 'p1', interfaceName: 'Gi0/1' })
      .catch((e: Error) => e)

    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).not.toContain('undefined')
    expect((err as Error).message).toContain('timeout of 25000ms exceeded')
  })

  it('keeps the status suffix when the agent answered with an HTTP error', async () => {
    http.post.mockRejectedValueOnce({ response: { status: 502, data: {} } })

    await expect(snmpTryInterfaceStats({ host: '10.0.0.1', profileId: 'p1', interfaceName: 'Gi0/1' }))
      .rejects.toThrow('SNMP try-interface-stats failed (502)')
  })

  it('prefers the agent error body', async () => {
    http.post.mockRejectedValueOnce({ response: { status: 400, data: { error: 'No SNMP communities in vault' } } })

    await expect(snmpTryInterfaceStats({ host: '10.0.0.1', profileId: 'p1', interfaceName: 'Gi0/1' }))
      .rejects.toThrow('No SNMP communities in vault')
  })
})

describe('formatSnmpValue', () => {
  it('renders unit variants as their type name', () => {
    expect(formatSnmpValue({ type: 'Null' })).toBe('Null')
    expect(formatSnmpValue({ type: 'NoSuchObject' })).toBe('NoSuchObject')
    expect(formatSnmpValue({ type: 'NoSuchInstance' })).toBe('NoSuchInstance')
    expect(formatSnmpValue({ type: 'EndOfMibView' })).toBe('EndOfMibView')
  })

  it('renders scalar variants from their value', () => {
    expect(formatSnmpValue({ type: 'Integer', value: 42 })).toBe('42')
    expect(formatSnmpValue({ type: 'Boolean', value: false })).toBe('false')
    expect(formatSnmpValue({ type: 'IpAddress', value: '10.0.0.1' })).toBe('10.0.0.1')
    expect(formatSnmpValue({ type: 'TimeTicks', value: 12345 })).toBe('12345')
  })

  it('renders OCTET STRING bytes as text when all printable', () => {
    const bytes = Array.from('Cisco IOS', (c) => c.charCodeAt(0))
    expect(formatSnmpValue({ type: 'OctetString', value: bytes })).toBe('Cisco IOS')
  })

  it('renders non-printable OCTET STRING bytes as colon-separated hex', () => {
    expect(formatSnmpValue({ type: 'OctetString', value: [0x00, 0x1a, 0xff, 0x0a] })).toBe('00:1a:ff:0a')
  })

  it('accepts a bare byte array', () => {
    expect(formatSnmpValue([0x41, 0x42])).toBe('AB')
  })
})
