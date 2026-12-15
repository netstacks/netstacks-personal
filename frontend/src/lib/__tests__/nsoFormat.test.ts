import { describe, it, expect } from 'vitest'
import { formatNsoText } from '../nsoFormat'

describe('formatNsoText', () => {
  it('pretty-prints JSON objects and arrays', () => {
    expect(formatNsoText('{"a":1,"b":[1,2]}')).toEqual({ text: JSON.stringify({ a: 1, b: [1, 2] }, null, 2), language: 'json' })
    expect(formatNsoText(' [1,2] ').language).toBe('json')
  })

  it('does not treat JSON scalars as JSON', () => {
    expect(formatNsoText('42')).toEqual({ text: '42', language: 'plaintext' })
    expect(formatNsoText('"x"').language).toBe('plaintext')
  })

  it('indents XML', () => {
    const out = formatNsoText('<config><interface><name>ge-0/0/0</name></interface></config>')
    expect(out.language).toBe('xml')
    expect(out.text.split('\n').length).toBeGreaterThan(2)
    expect(out.text).toContain('  <interface>')
  })

  it('leaves CLI text and malformed XML unchanged', () => {
    const cli = 'interface Loopback0\n ip address 192.0.2.1 255.255.255.255'
    expect(formatNsoText(cli)).toEqual({ text: cli, language: 'plaintext' })
    expect(formatNsoText('<not closed').language).toBe('plaintext')
    expect(formatNsoText('')).toEqual({ text: '', language: 'plaintext' })
  })

  it('can be applied to a JSON string field that embeds XML', () => {
    const embedded = JSON.parse('{"native":"<rpc><get/></rpc>"}').native
    expect(formatNsoText(embedded).language).toBe('xml')
  })
})
