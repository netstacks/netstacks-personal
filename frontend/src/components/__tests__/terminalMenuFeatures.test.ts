import { describe, expect, it } from 'vitest'
import { terminalLookups, terminalMenuGroups } from '../terminalMenuFeatures'
import type { FeatureId } from '../../features/registry'

const on = (...ids: FeatureId[]) => (id: FeatureId) => ids.includes(id)

describe('terminal menu groups follow the feature switches', () => {
  it('with everything off only the core groups remain', () => {
    expect(terminalMenuGroups(() => false)).toEqual({
      ai: false, logging: false, recording: false, saveToDocs: false, traceroute: false, customActions: false,
      // SNMP interface lookup is core (its routes are core).
      snmpQuickLook: true,
    })
  })

  it.each([
    ['ai', { ai: true }],
    ['recording', { logging: true, recording: true }],
    ['docs', { saveToDocs: true }],
    ['topology', { traceroute: true }],
    ['custom_actions', { customActions: true }],
  ] as const)('%s turns on only its own groups', (id, expected) => {
    const none = terminalMenuGroups(() => false)
    expect(terminalMenuGroups(on(id))).toEqual({ ...none, ...expected })
  })

  it('background lookups: nothing is fetched, registered or installed for a feature that is off', () => {
    expect(terminalLookups(() => false)).toEqual({ customActions: false, enrichPopup: false, userHighlighting: false, aiAssist: false })
    expect(terminalLookups(on('custom_actions'))).toMatchObject({ customActions: true, enrichPopup: false })
    expect(terminalLookups(on('enrichment'))).toMatchObject({ enrichPopup: true, customActions: false })
    expect(terminalLookups(on('highlighting'))).toMatchObject({ userHighlighting: true })
    expect(terminalLookups(on('ai'))).toMatchObject({ aiAssist: true })
  })
})
