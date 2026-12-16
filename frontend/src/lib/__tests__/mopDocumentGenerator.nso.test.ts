import { describe, it, expect } from 'vitest'
import { generateMopDocument, type MopDocumentData } from '../mopDocumentGenerator'

const data = (over: Partial<MopDocumentData> = {}): MopDocumentData => ({
  name: 'VPN', description: '', riskLevel: '', changeTicket: '', tags: [], createdAt: '2026-12-15T10:00:00Z', author: 'a',
  steps: [
    { step_type: 'change', command: '', execution_source: 'nso', nso_kind: 'service', nso_target_label: 'l3vpn acme',
      nso_request: { method: 'PUT', path: '/data/l3vpn:vpn/l3vpn=acme', body: { 'l3vpn:l3vpn': [{ name: 'acme' }] } } },
    { step_type: 'change', command: 'interface Gi1\n shutdown', execution_source: 'nso', nso_kind: 'config', nso_target_label: '2 devices' },
    { step_type: 'post_check', command: 'show ip int brief' },
  ],
  ...over,
})

describe('MOP document — NSO steps', () => {
  it('lists NSO steps as "NSO <kind>: <target>" rows', () => {
    const md = generateMopDocument(data())
    expect(md).toContain('| 1 | NSO service: l3vpn acme |')
    expect(md).toContain('| 2 | NSO config: 2 devices |')
    expect(md).toContain('`show ip int brief`')
  })

  it('has an NSO appendix with the request and payload', () => {
    const md = generateMopDocument(data())
    expect(md).toContain('## NSO Steps')
    expect(md).toContain('**Request:** `PUT /data/l3vpn:vpn/l3vpn=acme`')
    expect(md).toMatch(/```json\n\{\n {2}"l3vpn:l3vpn"/)
    expect(md).toMatch(/```text\ninterface Gi1\n shutdown\n```/)
  })

  it('records the dry-run, commit and approval from the execution', () => {
    const md = generateMopDocument(data({
      execution: {
        status: 'completed', diffs: {}, totalSteps: 1, passedSteps: 1, failedSteps: 0, skippedSteps: 0,
        devices: [{ id: 'lane', name: 'NSO', host: '', status: 'complete', steps: [{
          order: 0, type: 'change', command: '', status: 'passed', execution_source: 'nso', nso_kind: 'service',
          nso_target_label: 'l3vpn acme', nso_dry_run_output: '=== pe1 ===\n+ vlan 10', nso_rollback_id: 10042,
          approved_by: 'alice', approved_at: '2026-12-15T11:00:00Z', nso_modifications: 'interface Gi1\n description acme',
        }] }],
      },
    }))
    expect(md).toContain('### NSO results')
    expect(md).toContain('+ vlan 10')
    expect(md).toContain('Rollback file: 10042')
    expect(md).toMatch(/Approved by alice/)
    expect(md).toContain('description acme')
  })
})
