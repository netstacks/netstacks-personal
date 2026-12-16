import { describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useMopPlan } from '../useMopPlan';

function useHarness() {
  return useMopPlan({ markDirty: vi.fn(), selectedDeviceIds: new Set(), selectedDeviceList: [] });
}

describe('useMopPlan Test Terminal: NSO step previews', () => {
  it('opens the terminal, shows the preview and keeps it in history under NSO', async () => {
    const hook = renderHook(() => useHarness());
    const run = vi.fn(async () => ({ success: true, output: '+ description up', execution_time_ms: 5 }));
    await act(async () => { hook.result.current.testTerminal.handleRunPreview('st1', 'NSO dry-run: interface config', run); });
    const t = hook.result.current.testTerminal;
    expect(run).toHaveBeenCalledTimes(1);
    expect(t.testTerminalOpen).toBe(true);
    expect(t.testResult?.output).toBe('+ description up');
    expect(t.testHistory[0]).toMatchObject({ deviceName: 'NSO', command: 'NSO dry-run: interface config', success: true });
    expect(t.testRunning).toBe(false);
  });

  it('records a refusal or failure as a red history row with its reason', async () => {
    const hook = renderHook(() => useHarness());
    const run = vi.fn(async () => { throw new Error('NSO unreachable'); });
    await act(async () => { hook.result.current.testTerminal.handleRunPreview('st1', 'NSO check-sync', run); });
    await waitFor(() => expect(hook.result.current.testTerminal.testHistory[0]).toMatchObject({ success: false, error: 'NSO unreachable' }));
  });
});
