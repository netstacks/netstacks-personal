import { useState } from 'react'
import Switch from '../Switch'
import { confirmDialog } from '../ConfirmDialog'
import { setFeature } from '../../api/features'
import { FEATURES, type FeatureDef, type FeatureId } from '../../features/registry'
import { useFeatureStore } from '../../features/store'
import { getErrorMessage } from '../../api/errors'
import './FeaturesTab.css'

export interface FeaturesTabProps {
  /** Names of open tabs of this feature that have unsaved changes. */
  unsavedTabsFor: (id: FeatureId) => string[]
  /** Called after a feature has been switched off, to close its tabs. */
  onFeatureOff: (id: FeatureId) => void
  /** What this window has running for the feature (e.g. an active recording). */
  activeWorkFor?: (id: FeatureId) => string[]
  /** Finish that work and keep its result; awaited before the feature goes off. */
  stopWorkFor?: (id: FeatureId) => Promise<void>
}

const list = (items: string[]) => (
  <ul className="features-confirm-list">{items.map(item => <li key={item}>{item}</li>)}</ul>
)

/**
 * Settings → Features: one switch per optional feature. Everything here is
 * off until switched on; a feature that is off is not shown anywhere and
 * runs nothing.
 */
export default function FeaturesTab({ unsavedTabsFor, onFeatureOff, activeWorkFor, stopWorkFor }: FeaturesTabProps) {
  const values = useFeatureStore(s => s.values)
  const apply = useFeatureStore(s => s.apply)
  const [busy, setBusy] = useState<FeatureId | null>(null)
  const [errors, setErrors] = useState<Partial<Record<FeatureId, string>>>({})

  const setError = (id: FeatureId, message: string | undefined) => setErrors(prev => ({ ...prev, [id]: message }))

  const turnOff = async (feature: FeatureDef): Promise<void> => {
    const unsaved = unsavedTabsFor(feature.id)
    if (unsaved.length > 0) {
      const ok = await confirmDialog({
        title: `Turn off ${feature.name}?`,
        body: <>These tabs have unsaved changes and will close:{list(unsaved)}</>,
        confirmLabel: 'Close them and turn off',
        destructive: true,
      })
      if (!ok) return
    }
    // Work this window has running (a recording, a session log) is finished
    // and kept first: once the feature is off the agent refuses its routes.
    const active = activeWorkFor?.(feature.id) ?? []
    if (active.length > 0) {
      const ok = await confirmDialog({
        title: `Turn off ${feature.name}?`,
        body: <>These will be stopped and saved:{list(active)}</>,
        confirmLabel: 'Stop and turn off',
        destructive: true,
      })
      if (!ok) return
      await stopWorkFor?.(feature.id)
    }
    let result = await setFeature(feature.id, false)
    if (!result.ok && result.code === 'FEATURE_BUSY') {
      const ok = await confirmDialog({
        title: `Turn off ${feature.name}?`,
        body: <>Turning off {feature.name} will stop:{list(result.running)}</>,
        confirmLabel: 'Stop and turn off',
        destructive: true,
      })
      if (!ok) return
      result = await setFeature(feature.id, false, true)
    }
    if (result.ok) {
      apply(result.values)
      onFeatureOff(feature.id)
    } else {
      setError(feature.id, result.code === 'FEATURE_IN_USE' ? result.message : `Still running: ${result.running.join(', ')}`)
    }
  }

  const toggle = async (feature: FeatureDef, enabled: boolean): Promise<void> => {
    setBusy(feature.id)
    setError(feature.id, undefined)
    try {
      if (enabled) {
        const result = await setFeature(feature.id, true)
        if (result.ok) apply(result.values)
      } else {
        await turnOff(feature)
      }
    } catch (err) {
      setError(feature.id, `Could not change ${feature.name}: ${getErrorMessage(err)}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="features-tab">
      <p className="features-intro">
        NetStacks starts with the terminal, sessions, the vault and settings. Everything else is here, off until you
        turn it on. A feature that is off is hidden everywhere and runs nothing in the background.
      </p>
      {FEATURES.map(feature => (
        <div key={feature.id} className="features-row" data-feature={feature.id}>
          <div className="features-row-text">
            <span className="setting-label">{feature.name}</span>
            <span className="form-hint">{feature.description}</span>
            {errors[feature.id] && <span className="features-row-error" role="alert">{errors[feature.id]}</span>}
          </div>
          <Switch
            label={feature.name}
            checked={values?.[feature.id] === true}
            disabled={values === null || busy !== null}
            onChange={enabled => { void toggle(feature, enabled) }}
          />
        </div>
      ))}
    </div>
  )
}
