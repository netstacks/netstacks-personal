import { describe, it, expect } from 'vitest'
import { detectPayloadFormat, prepareTransaction } from '../nsoTransaction'

const RESTCONF_DATA = 'urn:ietf:params:xml:ns:yang:ietf-restconf'

describe('detectPayloadFormat', () => {
  it('recognises JSON and XML by their first character', () => {
    expect(detectPayloadFormat('  {"a": 1}')).toBe('json')
    expect(detectPayloadFormat('\n<devices/>')).toBe('xml')
    expect(detectPayloadFormat('set system host-name x')).toBeNull()
    expect(detectPayloadFormat('')).toBeNull()
  })
})

describe('prepareTransaction', () => {
  it('sends a JSON object as parsed JSON', () => {
    const r = prepareTransaction({ text: '{"tailf-ncs:devices": {"device": [{"name": "r1"}]}}', operation: 'merge', path: '/data' })
    expect(r).toEqual({ ok: true, request: { method: 'PATCH', path: '/data', body: { 'tailf-ncs:devices': { device: [{ name: 'r1' }] } } } })
  })

  it('maps the operation to the RESTCONF method', () => {
    const text = '{"x:y": {}}'
    expect(prepareTransaction({ text, operation: 'replace', path: '/data/x:y' })).toMatchObject({ ok: true, request: { method: 'PUT' } })
    expect(prepareTransaction({ text, operation: 'create', path: '/data' })).toMatchObject({ ok: true, request: { method: 'POST' } })
  })

  it('reports invalid JSON with the parser message', () => {
    const r = prepareTransaction({ text: '{"a": }', operation: 'merge', path: '/data' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/not valid JSON/)
  })

  it('rejects JSON that is not an object', () => {
    const r = prepareTransaction({ text: '[1, 2]', operation: 'merge', path: '/data' })
    expect(r.ok).toBe(false)
  })

  it('sends XML with one root as written', () => {
    const xml = '<devices xmlns="http://tail-f.com/ns/ncs"><device><name>r1</name></device></devices>'
    const r = prepareTransaction({ text: xml, operation: 'merge', path: '/data' })
    expect(r).toEqual({ ok: true, request: { method: 'PATCH', path: '/data', body_xml: xml } })
  })

  it("rewrites NSO's <config> export root to RESTCONF's <data>", () => {
    const xml = '<?xml version="1.0"?>\n<config xmlns="http://tail-f.com/ns/config/1.0"><devices xmlns="http://tail-f.com/ns/ncs"/></config>'
    const r = prepareTransaction({ text: xml, operation: 'merge', path: '/data' })
    expect(r.ok && r.request.body_xml).toBe(`<data xmlns="${RESTCONF_DATA}"><devices xmlns="http://tail-f.com/ns/ncs"/></data>`)
  })

  it('wraps several top-level elements (get-modifications XML) in <data>', () => {
    const xml = '<devices xmlns="http://tail-f.com/ns/ncs"/>\n<services xmlns="http://tail-f.com/ns/ncs"/>'
    const r = prepareTransaction({ text: xml, operation: 'merge', path: '/data' })
    expect(r.ok && r.request.body_xml).toBe(`<data xmlns="${RESTCONF_DATA}">${xml}</data>`)
  })

  it('reports XML that does not parse', () => {
    const r = prepareTransaction({ text: '<devices><device></devices>', operation: 'merge', path: '/data' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/not valid XML/)
  })

  it('refuses to replace the whole datastore', () => {
    for (const path of ['/data', '/data/', '']) {
      const r = prepareTransaction({ text: '{"x:y": {}}', operation: 'replace', path })
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.error).toMatch(/whole/)
    }
  })

  it('needs a path under /data', () => {
    const r = prepareTransaction({ text: '{"x:y": {}}', operation: 'merge', path: '/operations/x' })
    expect(r.ok).toBe(false)
  })

  it('asks for a payload when there is none', () => {
    const r = prepareTransaction({ text: '   ', operation: 'merge', path: '/data' })
    expect(r.ok).toBe(false)
  })
})
