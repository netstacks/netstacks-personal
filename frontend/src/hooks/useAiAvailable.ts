import { useEffect, useState } from 'react';
import { getAiConfig, getAiStatus } from '../api/ai';
import { getCurrentMode } from '../api/client';
import { useFeature } from '../features/store';

/** True once an AI provider is known to be configured (personal: the saved
 *  provider config; enterprise: the Controller's AI status). False while
 *  loading and on any error, so AI-only choices stay hidden until usable. */
export function useAiAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  // AI turned off in Settings → Features: not available, and nothing is asked.
  const aiOn = useFeature('ai');
  useEffect(() => {
    let live = true;
    if (!aiOn) return;
    (async () => {
      try {
        const ok = getCurrentMode() === 'enterprise'
          ? (await getAiStatus()).configured
          : !!(await getAiConfig())?.provider;
        if (live) setAvailable(ok);
      } catch {
        if (live) setAvailable(false);
      }
    })();
    return () => { live = false; };
  }, [aiOn]);
  return aiOn && available;
}
