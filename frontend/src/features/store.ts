import { useCallback } from 'react'
import { create } from 'zustand'
import { getFeatures } from '../api/features'
import { getCurrentMode } from '../api/client'
import { useCapabilitiesStore } from '../stores/capabilitiesStore'
import type { FeatureName } from '../types/capabilities'
import { allFeatures, type FeatureId, type FeatureValues } from './registry'
import { onFeatureDisabled } from './disabledSignal'

const RETRY_MS = 2000

interface FeatureState {
  /** null until the agent has answered: everything optional is off. */
  values: FeatureValues | null
  /** Fetch the switches, retrying until the agent answers. Local mode only. */
  load: () => Promise<void>
  apply: (values: FeatureValues) => void
}

let loading: Promise<void> | null = null

export const useFeatureStore = create<FeatureState>((set) => ({
  values: null,
  apply: (values) => set({ values }),
  load: () => {
    if (getCurrentMode() === 'enterprise') return Promise.resolve()
    loading ??= (async () => {
      try {
        for (;;) {
          try {
            set({ values: await getFeatures() })
            return
          } catch {
            await new Promise(resolve => setTimeout(resolve, RETRY_MS))
          }
        }
      } finally {
        loading = null
      }
    })()
    return loading
  },
}))

// A switch changed in another window reaches this one when a request is
// refused, and when the window regains focus.
onFeatureDisabled(() => { void useFeatureStore.getState().load() })
if (typeof window !== 'undefined') {
  window.addEventListener('focus', () => {
    if (useFeatureStore.getState().values) void useFeatureStore.getState().load()
  })
}

function answer(values: FeatureValues | null, id: FeatureId, enterpriseCapability: FeatureName | undefined, hasCapability: (n: FeatureName) => boolean): boolean {
  if (getCurrentMode() === 'enterprise') return enterpriseCapability ? hasCapability(enterpriseCapability) : true
  return values?.[id] === true
}

/**
 * Is this feature available? The one question every tab, menu item, command
 * and settings page asks.
 *
 * Local mode: the user's switch. Enterprise mode: the Controller decides, so
 * this never restricts — it returns the named Controller capability if one is
 * given, otherwise true (the call site keeps its own enterprise condition).
 */
export function featureOn(id: FeatureId, enterpriseCapability?: FeatureName): boolean {
  return answer(useFeatureStore.getState().values, id, enterpriseCapability, n => useCapabilitiesStore.getState().hasFeature(n))
}

/** `featureOn` as a hook: the component re-renders when a switch changes. */
export function useFeature(id: FeatureId, enterpriseCapability?: FeatureName): boolean {
  const values = useFeatureStore(s => s.values)
  const hasCapability = useCapabilitiesStore(s => s.hasFeature)
  useCapabilitiesStore(s => s.capabilities)
  return answer(values, id, enterpriseCapability, hasCapability)
}

/** `featureOn` for a component that asks about several features: a function that re-renders its caller when a switch changes. */
export function useFeatures(): (id: FeatureId, enterpriseCapability?: FeatureName) => boolean {
  const values = useFeatureStore(s => s.values)
  const hasCapability = useCapabilitiesStore(s => s.hasFeature)
  useCapabilitiesStore(s => s.capabilities)
  return useCallback((id, enterpriseCapability) => answer(values, id, enterpriseCapability, hasCapability), [values, hasCapability])
}

/** The local switch itself, whatever the mode. For code that is told the mode by its caller. */
export function switchOn(id: FeatureId): boolean {
  return useFeatureStore.getState().values?.[id] === true
}

/** For surfaces that exist only in local mode: the switch, and off in enterprise mode. */
export function localFeatureOn(id: FeatureId): boolean {
  return getCurrentMode() !== 'enterprise' && useFeatureStore.getState().values?.[id] === true
}

export function useLocalFeature(id: FeatureId): boolean {
  const values = useFeatureStore(s => s.values)
  return getCurrentMode() !== 'enterprise' && values?.[id] === true
}

/** Tests only: set the switches without an agent. */
export function setFeaturesForTests(values: 'all' | 'none' | Partial<FeatureValues>): void {
  useFeatureStore.setState({
    values: values === 'all' ? allFeatures(true) : values === 'none' ? allFeatures(false) : { ...allFeatures(false), ...values },
  })
}
