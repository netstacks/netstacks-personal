import { describe, it, expect, vi } from 'vitest'
import { getCustomCommandMenuItems } from '../ContextMenu'
import type { Detection } from '../../types/detection'

const detection = { id: 'd', type: 'ipv4', value: '10.0.0.1', normalizedValue: '10.0.0.1', line: 0, metadata: { type: 'ipv4' } } as unknown as Detection
const cmd = { id: 'c1', name: 'Open in NetBox', command: '{netbox_ip.display_url}', detection_types: '["ipv4"]', enabled: true, action_type: 'url' }

describe('custom "Open URL" actions in the right-click menu', () => {
  it('passes the URL template and the detected value to the opener', () => {
    const onOpenUrl = vi.fn()
    const items = getCustomCommandMenuItems([cmd], detection, vi.fn(), undefined, undefined, onOpenUrl)
    const item = items.find(i => i.label === 'Open in NetBox')!
    item.action()
    expect(onOpenUrl).toHaveBeenCalledWith('{netbox_ip.display_url}', '10.0.0.1')
  })

  it('never sends an Open URL action to the terminal as a command', () => {
    const onRun = vi.fn()
    const items = getCustomCommandMenuItems([cmd], detection, onRun)
    expect(items.find(i => i.label === 'Open in NetBox')).toBeUndefined()
    expect(onRun).not.toHaveBeenCalled()
  })
})

describe('custom actions whose type needs another feature', () => {
  const script = { id: 's1', name: 'Run audit', command: '', detection_types: null, enabled: true, action_type: 'script', script_id: 'sc1' }
  const api = { id: 'q1', name: 'Look up in IPAM', command: '', detection_types: null, enabled: true, action_type: 'quick_action', quick_action_id: 'qa1', quick_action_variable: 'ip' }
  const plain = { id: 't1', name: 'Ping it', command: 'ping {value}', detection_types: null, enabled: true }
  const labels = (on: (id: string) => boolean) =>
    getCustomCommandMenuItems([script, api, plain, cmd], detection, vi.fn(), vi.fn(), vi.fn(), vi.fn(), on as never)
      .filter(i => !i.divider).map(i => i.label)

  it('a script-type custom action is omitted while scripts is off, and returns when it is on', () => {
    expect(labels(id => id !== 'scripts')).not.toContain('Run audit')
    expect(labels(() => true)).toContain('Run audit')
  })

  it('an API quick-action custom action is omitted while apis is off', () => {
    expect(labels(id => id !== 'apis')).not.toContain('Look up in IPAM')
    expect(labels(() => true)).toContain('Look up in IPAM')
  })

  it('terminal and url custom actions are unaffected by scripts and apis', () => {
    expect(labels(() => false)).toEqual(['Ping it', 'Open in NetBox'])
  })

  it('shows nothing, not a lone divider, when every applicable action is omitted', () => {
    expect(getCustomCommandMenuItems([script], detection, vi.fn(), vi.fn(), vi.fn(), vi.fn(), () => false)).toEqual([])
  })
})

describe('the standard terminal menu without AI', () => {
  it('keeps copy, paste and session settings and drops every AI item', async () => {
    const { getAIMenuItems } = await import('../ContextMenu')
    const args = ['show version', vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn()] as const
    const withAi = getAIMenuItems(...args).map(i => i.id)
    expect(withAi).toEqual(expect.arrayContaining(['ask-ai', 'ai-explain', 'ai-fix', 'ai-suggest', 'copy', 'paste']))
    const items = getAIMenuItems(...args, false)
    expect(items.filter(i => !i.divider).map(i => i.id)).toEqual(['copy', 'paste', 'session-settings'])
    expect(items[0].divider).toBeFalsy()
  })
})

describe('detection menu without AI', () => {
  it('drops the items that ask the AI and keeps the rest', async () => {
    const { getDetectionMenuItems } = await import('../ContextMenu')
    const vlan = { id: 'd', type: 'vlan', value: '120', normalizedValue: '120', line: 0, metadata: { type: 'vlan' } } as unknown as Detection
    const ids = (ai: boolean) => getDetectionMenuItems(vlan, vi.fn(), vi.fn(), vi.fn(), undefined, ai).map(i => i.id)
    expect(ids(true)).toContain('detection-vlan-info')
    expect(ids(false)).not.toContain('detection-vlan-info')
    expect(ids(false)).toContain('detection-copy')
    expect(ids(false)[0]).not.toBe('detection-divider')
  })
})
