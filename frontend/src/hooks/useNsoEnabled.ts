import { useLocalFeature } from '../features/store'

/**
 * Whether NSO features may show anywhere: the Cisco NSO feature is on
 * (Settings → Features) and the app is not in enterprise (controller) mode.
 * Every NSO part of the UI outside the NSO tab checks this.
 */
export function useNsoEnabled(): boolean {
  return useLocalFeature('nso')
}
