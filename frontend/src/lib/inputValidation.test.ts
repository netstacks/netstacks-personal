import { describe, it, expect } from 'vitest'
import { validatePort, validateRegexPattern } from './inputValidation'

describe('validateRegexPattern', () => {
  it('accepts valid patterns', () => {
    expect(validateRegexPattern('error|warning')).toBeNull()
    expect(validateRegexPattern('\\bGi\\d+')).toBeNull()
  })
  it('rejects unclosed groups', () => {
    expect(validateRegexPattern('([unclosed')).toMatch(/^Invalid regular expression/)
  })
})

describe('validatePort', () => {
  it('accepts 1..65535', () => {
    expect(validatePort(1)).toBeNull()
    expect(validatePort('22')).toBeNull()
    expect(validatePort(65535)).toBeNull()
  })
  it('rejects out-of-range and non-numeric', () => {
    expect(validatePort(0)).not.toBeNull()
    expect(validatePort('99999')).toMatch(/between 1 and 65535/)
    expect(validatePort('')).not.toBeNull()
    expect(validatePort('2x')).not.toBeNull()
    expect(validatePort(-5)).not.toBeNull()
    expect(validatePort(22.5)).not.toBeNull()
  })
})
