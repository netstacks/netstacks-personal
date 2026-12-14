import { describe, it, expect, vi, beforeEach } from 'vitest';

let mode: 'standalone' | 'enterprise' = 'standalone';
const http = {
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
};
vi.mock('../client', () => ({
  getClient: () => ({ mode, http }),
  getCurrentMode: () => mode,
}));

import { listScripts, getScript, updateScript, approveScript, generateScript, sseDataValue, scriptStreamHttpError } from '../scripts';
import { AiNotConfiguredError, describeAiError } from '../ai';

/** A row exactly as the Controller serialises it (routes/scripts.rs ScriptResponse). */
const controllerRow = {
  id: 's1',
  name: 'collect',
  content: 'print(1)',
  is_template: false,
  last_run_at: null,
  shared: true,
  owner_name: 'alice',
  is_own: false,
  can_edit: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  created_by_role: 'ai',
  approved: false,
  approved_at: null,
  approved_by: null,
};

const mapped = {
  id: 's1',
  name: 'collect',
  content: 'print(1)',
  last_run_at: null,
  shared: true,
  owner_name: 'alice',
  is_own: false,
  can_edit: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  created_by: 'ai',
  approved: false,
};

beforeEach(() => {
  mode = 'standalone';
  for (const fn of Object.values(http)) fn.mockReset();
});

describe('scripts API — Controller shape', () => {
  it('maps created_by_role to created_by and keeps can_edit on every read and write', async () => {
    mode = 'enterprise';
    http.get.mockResolvedValueOnce({ data: [controllerRow, { ...controllerRow, id: 's2', created_by_role: 'user', can_edit: true, approved: true }] });
    const list = await listScripts();
    expect(list[0]).toEqual(mapped);
    expect(list[1]).toMatchObject({ id: 's2', created_by: 'user', can_edit: true, approved: true });

    http.get.mockResolvedValueOnce({ data: controllerRow });
    expect(await getScript('s1')).toEqual(mapped);

    http.put.mockResolvedValueOnce({ data: { ...controllerRow, can_edit: true } });
    expect(await updateScript('s1', { content: 'x' })).toEqual({ ...mapped, can_edit: true });

    http.post.mockResolvedValueOnce({ data: { ...controllerRow, approved: true } });
    expect(await approveScript('s1')).toEqual({ ...mapped, approved: true });
  });

  it('passes the standalone agent shape through unchanged', async () => {
    const local = { id: 'l1', name: 'n', content: 'c', last_run_at: null, created_at: 't', updated_at: 't', created_by: 'ai', approved: false };
    http.get.mockResolvedValueOnce({ data: [local] });
    expect(await listScripts()).toEqual([local]);
  });
});

describe('AI not configured wording', () => {
  const notConfigured = { response: { status: 503, data: { code: 'NOT_CONFIGURED' } } };

  it('points standalone users at their own Settings > AI', async () => {
    http.post.mockRejectedValueOnce(notConfigured);
    await expect(generateScript('x')).rejects.toThrow('Add your API key in Settings > AI');
    expect(describeAiError(new AiNotConfiguredError('raw'), 'f')).toBe('AI not configured. Add your API key in Settings > AI.');
  });

  it('tells enterprise users the administrator configures AI on the Controller', async () => {
    mode = 'enterprise';
    http.post.mockRejectedValueOnce(notConfigured);
    const err = await generateScript('x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiNotConfiguredError);
    expect((err as Error).message).toMatch(/administrator.*Controller/);
    expect((err as Error).message).not.toMatch(/Settings > AI/);
    expect(describeAiError(new AiNotConfiguredError('raw'), 'f')).toMatch(/administrator.*LLM Providers/);
  });
});

describe('script stream helpers', () => {
  it('sseDataValue strips exactly one leading space after data:', () => {
    expect(sseDataValue('data: hello')).toBe('hello');
    expect(sseDataValue('data:hello')).toBe('hello');
    expect(sseDataValue('data:  two spaces')).toBe(' two spaces');
    expect(sseDataValue('data:')).toBe('');
    expect(sseDataValue('data: ')).toBe('');
    expect(sseDataValue('event: stdout')).toBeNull();
  });

  it('scriptStreamHttpError surfaces the JSON error message, not the raw body', () => {
    const err = scriptStreamHttpError('{"error":"Script failed to start","code":"SOMETHING"}', 500);
    expect(err.message).toBe('Script failed to start');
  });

  it('scriptStreamHttpError maps APPROVAL_REQUIRED to a friendly message', () => {
    const body = JSON.stringify({ error: 'Approve the script first', code: 'APPROVAL_REQUIRED' });
    expect(scriptStreamHttpError(body, 403).message).toBe('Approve the script first');
    const bare = JSON.stringify({ code: 'APPROVAL_REQUIRED' });
    expect(scriptStreamHttpError(bare, 403).message).toMatch(/authored by the AI.*Approve/);
  });

  it('scriptStreamHttpError falls back to plain text, then status', () => {
    expect(scriptStreamHttpError('plain failure', 500).message).toBe('plain failure');
    expect(scriptStreamHttpError('', 502).message).toBe('Script execution failed (502)');
    expect(scriptStreamHttpError('42', 500).message).toBe('42');
  });
});
