import { describe, it, expect } from 'vitest'
import { configVariables, pairListOf, referencedEntry } from '../nsoReferences'
import type { NsoField } from '../nsoSchema'

const leaf = (name: string, extra: Partial<NsoField> = {}): NsoField =>
  ({ kind: 'leaf', name, prefix: 'x', description: '', mandatory: false, isKey: false, ...extra })

describe('pairListOf', () => {
  it('finds a list made of one key and one value leaf', () => {
    const list: NsoField = { ...leaf('variable'), kind: 'list', keys: ['name'], children: [leaf('name', { isKey: true }), leaf('value')] }
    expect(pairListOf(list)).toEqual({ key: 'name', value: 'value' })
  })
  it('ignores other lists', () => {
    const wide: NsoField = { ...leaf('peer'), kind: 'list', keys: ['id'], children: [leaf('id', { isKey: true }), leaf('a'), leaf('b')] }
    expect(pairListOf(wide)).toBeNull()
    expect(pairListOf(leaf('x'))).toBeNull()
  })
})

describe('referencedEntry', () => {
  it('turns a leafref target and a chosen value into the entry it names', () => {
    expect(referencedEntry('/ncs:devices/template/name', 'ntp')).toBe('/ncs:devices/template{ntp}')
    expect(referencedEntry('/x:a/b/x:id', 'two words')).toBe('/x:a/b{"two words"}')
  })
})

describe('configVariables', () => {
  it('lists the $variables a configuration uses, once each, in order', () => {
    const cfg = 'ntp {\n server {$NTP_SERVER} {\n  prefer {$PREFER};\n }\n key {$NTP_SERVER};\n vrf {$VRF-NAME};\n}'
    expect(configVariables(cfg)).toEqual(['NTP_SERVER', 'PREFER', 'VRF-NAME'])
  })
  it('leaves out the variables NSO binds itself', () => {
    expect(configVariables('hostname {$DEVICE}; x {$TEMPLATE_NAME}; y {$Y};')).toEqual(['Y'])
  })
})
