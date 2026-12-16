import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({ setFeature: vi.fn(), getFeatures: vi.fn() }))
const confirm = vi.hoisted(() => ({ confirmDialog: vi.fn() }))
vi.mock('../../../api/features', () => api)
vi.mock('../../ConfirmDialog', () => confirm)
vi.mock('../../../api/client', () => ({ getCurrentMode: () => 'standalone', getRemoteAgentHost: () => null }))

import FeaturesTab from '../FeaturesTab'
import { FEATURES, allFeatures } from '../../../features/registry'
import { featureOn, setFeaturesForTests } from '../../../features/store'
import { SETTINGS_TABS, availableSettingsTabs } from '../../../lib/settingsTabs'

const sw = (name: string) => screen.getByRole('switch', { name })
const props = () => ({ unsavedTabsFor: vi.fn((): string[] => []), onFeatureOff: vi.fn() })

beforeEach(() => {
  api.setFeature.mockReset()
  confirm.confirmDialog.mockReset()
})

describe('Settings → Features', () => {
  it('shows one switch per feature, reflecting what is on', () => {
    setFeaturesForTests({ mops: true })
    render(<FeaturesTab {...props()} />)
    expect(screen.getAllByRole('switch')).toHaveLength(20)
    for (const f of FEATURES) expect(sw(f.name)).toBeInTheDocument()
    expect(sw('AI')).toHaveAttribute('aria-checked', 'false')
    expect(sw('MOPs')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText(/no AI model is ever called/)).toBeInTheDocument()
  })

  it('turns a feature on with one call, without asking', async () => {
    setFeaturesForTests('none')
    api.setFeature.mockResolvedValue({ ok: true, values: { ...allFeatures(false), snippets: true } })
    render(<FeaturesTab {...props()} />)
    fireEvent.click(sw('Snippets'))
    await waitFor(() => expect(sw('Snippets')).toHaveAttribute('aria-checked', 'true'))
    expect(api.setFeature).toHaveBeenCalledWith('snippets', true)
    expect(confirm.confirmDialog).not.toHaveBeenCalled()
    expect(featureOn('snippets')).toBe(true)
  })

  it('asks before stopping running work, then forces', async () => {
    setFeaturesForTests({ tunnels: true })
    api.setFeature
      .mockResolvedValueOnce({ ok: false, code: 'FEATURE_BUSY', running: ['2 open tunnels'] })
      .mockResolvedValueOnce({ ok: true, values: allFeatures(false) })
    confirm.confirmDialog.mockResolvedValue(true)
    const p = props()
    render(<FeaturesTab {...p} />)
    fireEvent.click(sw('Tunnels'))
    await waitFor(() => expect(p.onFeatureOff).toHaveBeenCalledWith('tunnels'))
    expect(confirm.confirmDialog).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(confirm.confirmDialog.mock.calls[0][0])).toContain('2 open tunnels')
    expect(api.setFeature.mock.calls).toEqual([['tunnels', false], ['tunnels', false, true]])
    expect(sw('Tunnels')).toHaveAttribute('aria-checked', 'false')
  })

  it('does nothing more when that confirmation is cancelled', async () => {
    setFeaturesForTests({ tunnels: true })
    api.setFeature.mockResolvedValue({ ok: false, code: 'FEATURE_BUSY', running: ['1 open tunnel'] })
    confirm.confirmDialog.mockResolvedValue(false)
    const p = props()
    render(<FeaturesTab {...p} />)
    fireEvent.click(sw('Tunnels'))
    await waitFor(() => expect(confirm.confirmDialog).toHaveBeenCalled())
    expect(api.setFeature).toHaveBeenCalledTimes(1)
    expect(sw('Tunnels')).toHaveAttribute('aria-checked', 'true')
    expect(p.onFeatureOff).not.toHaveBeenCalled()
  })

  it('explains why MOPs cannot be turned off during an execution', async () => {
    setFeaturesForTests({ mops: true })
    api.setFeature.mockResolvedValue({ ok: false, code: 'FEATURE_IN_USE', message: 'A MOP execution is running. Finish or abort it first.' })
    const p = props()
    render(<FeaturesTab {...p} />)
    fireEvent.click(sw('MOPs'))
    expect(await screen.findByText('A MOP execution is running. Finish or abort it first.')).toBeInTheDocument()
    expect(sw('MOPs')).toHaveAttribute('aria-checked', 'true')
    expect(p.onFeatureOff).not.toHaveBeenCalled()
  })

  it('asks before closing tabs with unsaved changes, and stops if the answer is no', async () => {
    setFeaturesForTests({ docs: true })
    confirm.confirmDialog.mockResolvedValue(false)
    const p = props()
    p.unsavedTabsFor.mockReturnValue(['notes.md', 'runbook.md'])
    render(<FeaturesTab {...p} />)
    fireEvent.click(sw('Documents'))
    await waitFor(() => expect(confirm.confirmDialog).toHaveBeenCalled())
    const asked = JSON.stringify(confirm.confirmDialog.mock.calls[0][0])
    expect(asked).toContain('notes.md')
    expect(asked).toContain('runbook.md')
    expect(p.unsavedTabsFor).toHaveBeenCalledWith('docs')
    expect(api.setFeature).not.toHaveBeenCalled()
  })

  it('shows a failure on the row and leaves the switch as it was', async () => {
    setFeaturesForTests('none')
    api.setFeature.mockRejectedValue(new Error('agent unreachable'))
    render(<FeaturesTab {...props()} />)
    fireEvent.click(sw('Topology'))
    expect(await screen.findByText(/agent unreachable/)).toBeInTheDocument()
    expect(sw('Topology')).toHaveAttribute('aria-checked', 'false')
  })

  it('is listed directly after General, in local mode only', () => {
    expect(SETTINGS_TABS.map(t => t.tab).slice(0, 2)).toEqual(['general', 'features'])
    const tabs = (isEnterprise: boolean) => availableSettingsTabs({ isEnterprise, hasFeature: () => true }).map(t => t.tab)
    expect(tabs(false)).toContain('features')
    expect(tabs(true)).not.toContain('features')
  })

  it('is not offered in a remote-agent window, which follows the app that opened it', () => {
    window.history.replaceState({}, '', '/?remoteAgentUrl=https%3A%2F%2F127.0.0.1%3A9&remoteAgentToken=t')
    try {
      expect(availableSettingsTabs({ isEnterprise: false, hasFeature: () => true }).map(t => t.tab)).not.toContain('features')
    } finally {
      window.history.replaceState({}, '', '/')
    }
  })

  it('asks before stopping an active recording, finishes it, then turns the feature off', async () => {
    setFeaturesForTests({ recording: true })
    api.setFeature.mockResolvedValue({ ok: true, values: allFeatures(false) })
    confirm.confirmDialog.mockResolvedValue(true)
    const order: string[] = []
    api.setFeature.mockImplementation(async () => { order.push('put'); return { ok: true, values: allFeatures(false) } })
    const p = {
      ...props(),
      activeWorkFor: vi.fn((id: string) => (id === 'recording' ? ['Recording of core-sw1'] : [])),
      stopWorkFor: vi.fn(async () => { order.push('stopped') }),
    }
    render(<FeaturesTab {...p} />)
    fireEvent.click(sw('Recording and logs'))
    await waitFor(() => expect(p.onFeatureOff).toHaveBeenCalledWith('recording'))
    expect(JSON.stringify(confirm.confirmDialog.mock.calls[0][0])).toContain('Recording of core-sw1')
    expect(p.stopWorkFor).toHaveBeenCalledWith('recording')
    // Finished and kept before the agent starts refusing the feature's routes.
    expect(order).toEqual(['stopped', 'put'])
  })

  it('leaves the recording running when that confirmation is cancelled', async () => {
    setFeaturesForTests({ recording: true })
    confirm.confirmDialog.mockResolvedValue(false)
    const p = { ...props(), activeWorkFor: () => ['Recording of core-sw1'], stopWorkFor: vi.fn(async () => {}) }
    render(<FeaturesTab {...p} />)
    fireEvent.click(sw('Recording and logs'))
    await waitFor(() => expect(confirm.confirmDialog).toHaveBeenCalled())
    expect(p.stopWorkFor).not.toHaveBeenCalled()
    expect(api.setFeature).not.toHaveBeenCalled()
  })
})
