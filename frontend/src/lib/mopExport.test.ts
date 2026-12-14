import { describe, it, expect, vi } from 'vitest';

vi.mock('../api/client', () => ({
  getClient: () => ({ http: {} }),
  getCurrentMode: () => 'standalone',
}));

import { parseMopPackageJson } from './mopExport';

const basePkg = {
  format: 'netstacks-mop',
  version: '2.0',
  exported_at: '2026-01-01T00:00:00.000Z',
  source: 'NetStacks Controller',
  mop: {
    name: 'Core change',
    author: 'alice',
    steps: [{ step_type: 'pre_check', command: 'show version', order: 1 }],
  },
};

const parse = (obj: unknown) => parseMopPackageJson(JSON.stringify(obj));

describe('parseMopPackageJson defaults (NS-API-38)', () => {
  it('keeps exported_at and source when present', () => {
    const { package: pkg } = parse(basePkg);
    expect(pkg.exported_at).toBe('2026-01-01T00:00:00.000Z');
    expect(pkg.source).toBe('NetStacks Controller');
  });

  it('fills exported_at with an ISO timestamp and source with "import" when missing', () => {
    const { exported_at: _e, source: _s, ...rest } = basePkg;
    const before = Date.now();
    const { package: pkg } = parse(rest);
    expect(pkg.source).toBe('import');
    expect(typeof pkg.exported_at).toBe('string');
    expect(new Date(pkg.exported_at).toISOString()).toBe(pkg.exported_at);
    expect(Date.parse(pkg.exported_at)).toBeGreaterThanOrEqual(before - 1000);
  });

  it('numbers steps by index+1 when order is missing, keeping existing order', () => {
    const { mop: _m, ...rest } = basePkg;
    const pkg = parse({
      ...rest,
      mop: {
        name: 'n',
        author: 'a',
        steps: [
          { step_type: 'pre_check', command: 'a' },
          { step_type: 'change', command: 'b', order: 7 },
          { step_type: 'post_check', command: 'c' },
        ],
      },
    }).package;
    expect(pkg.mop.steps.map((s) => s.order)).toEqual([1, 7, 3]);
  });

  it('defaults a missing step_type to "change" without warning about it', () => {
    const { package: pkg, warnings } = parse({
      ...basePkg,
      mop: { name: 'n', author: 'a', steps: [{ command: 'show clock' }] },
    });
    expect(pkg.mop.steps[0].step_type).toBe('change');
    expect(warnings).toEqual([]);
  });

  it('still rejects packages without a usable command', () => {
    expect(() => parse({ ...basePkg, mop: { name: 'n', author: 'a', steps: [{ step_type: 'change' }] } }))
      .toThrow('Step 1 has an empty or missing command');
  });

  it('leaves device_overrides handling unchanged', () => {
    const { package: pkg, warnings } = parse({
      ...basePkg,
      mop: { ...basePkg.mop, device_overrides: { r1: {} } },
    });
    expect(pkg.mop).not.toHaveProperty('device_overrides');
    expect(warnings).toContain('device_overrides migrated to per-step device_scope — review device targeting');
  });
});
