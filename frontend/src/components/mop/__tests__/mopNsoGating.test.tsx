import { describe, it, expect } from 'vitest'
import { planStepSources } from '../mopHelpers'

// The MopWorkspace wiring (NSO target only with NSO on, options card only
// with NSO steps + NSO on) is exercised in MopNsoTarget / MopExecuteTab tests
// and by the mock-browser run; this pins the Plan tab's source list.
describe('NSO gating — Plan step sources', () => {
  it('offers NSO only when NSO is enabled', () => {
    expect(planStepSources(false)).toEqual(['cli', 'quick_action', 'script'])
    expect(planStepSources(true)).toEqual(['cli', 'quick_action', 'script', 'nso'])
  })
})
