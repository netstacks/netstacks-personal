import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

vi.mock('../../api/ai', () => ({ getAiConfig: vi.fn(), getAiStatus: vi.fn() }));
vi.mock('../../api/client', () => ({ getCurrentMode: vi.fn(() => 'standalone') }));

import * as ai from '../../api/ai';
import * as client from '../../api/client';
import { useAiAvailable } from '../useAiAvailable';

const m = <T,>(f: T) => f as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => { m(ai.getAiConfig).mockReset(); m(ai.getAiStatus).mockReset(); m(client.getCurrentMode).mockReturnValue('standalone'); });

describe('useAiAvailable', () => {
  it('is false until a provider is configured', async () => {
    m(ai.getAiConfig).mockResolvedValue(null);
    const { result } = renderHook(() => useAiAvailable());
    await waitFor(() => expect(m(ai.getAiConfig)).toHaveBeenCalled());
    expect(result.current).toBe(false);
  });

  it('is true with a configured provider (standalone)', async () => {
    m(ai.getAiConfig).mockResolvedValue({ provider: 'anthropic', model: 'x' });
    const { result } = renderHook(() => useAiAvailable());
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('asks the Controller in enterprise mode', async () => {
    m(client.getCurrentMode).mockReturnValue('enterprise');
    m(ai.getAiStatus).mockResolvedValue({ configured: true, providers: [] });
    const { result } = renderHook(() => useAiAvailable());
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('a failing lookup means not available', async () => {
    m(ai.getAiConfig).mockRejectedValue(new Error('x'));
    const { result } = renderHook(() => useAiAvailable());
    await waitFor(() => expect(m(ai.getAiConfig)).toHaveBeenCalled());
    expect(result.current).toBe(false);
  });

  it('is false when AI is off even with a provider configured', async () => {
    const { setFeaturesForTests } = await import('../../features/store');
    setFeaturesForTests('none');
    m(ai.getAiConfig).mockResolvedValue({ provider: 'anthropic', model: 'x' });
    const { result } = renderHook(() => useAiAvailable());
    await new Promise(r => setTimeout(r, 20));
    expect(result.current).toBe(false);
    expect(m(ai.getAiConfig)).not.toHaveBeenCalled();
  });
});
