import { describe, expect, it } from 'vitest'
import { instanceIdToKeypath, splitInstanceKeypath } from '../nsoSchema'

describe('overlay labels for CLI-form backpointers', () => {
  it('splits /rfs-igp:rfs-igp{site-a} into service and instance', () => {
    const { base, keys } = splitInstanceKeypath(instanceIdToKeypath('/rfs-igp:rfs-igp{site-a}'))
    expect(base).toBe('/rfs-igp:rfs-igp')
    expect(keys).toEqual(['site-a'])
  })
  it('keeps quoted keys with spaces', () => {
    expect(splitInstanceKeypath(instanceIdToKeypath('/a:b{"two words" x}')).keys).toEqual(['two words', 'x'])
  })
})
