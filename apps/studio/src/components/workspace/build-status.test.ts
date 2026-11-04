import { describe, expect, it } from 'vitest';
import type { BuildStatus } from '@/lib/api';
import { buildDisplay } from './build-status';

const base: BuildStatus = {
  state: 'idle',
  requestedAt: null,
  startedAt: null,
  finishedAt: null,
  error: null,
  siteBuiltAt: null,
};

describe('buildDisplay', () => {
  it('belum ada build bila antrean kosong dan situs belum ada', () => {
    expect(buildDisplay(undefined)).toEqual({ state: 'none', at: null });
    expect(buildDisplay(base)).toEqual({ state: 'none', at: null });
  });

  it('setelah API restart, situs di disk dianggap build berhasil terakhir', () => {
    expect(buildDisplay({ ...base, siteBuiltAt: '2026-11-03T01:00:00.000Z' })).toEqual({
      state: 'success',
      at: '2026-11-03T01:00:00.000Z',
    });
  });

  it('status antrean diutamakan', () => {
    const site = { siteBuiltAt: '2026-11-01T00:00:00.000Z' };
    expect(buildDisplay({ ...base, ...site, state: 'queued', requestedAt: 'r' })).toEqual({
      state: 'queued',
      at: 'r',
    });
    expect(buildDisplay({ ...base, ...site, state: 'building', startedAt: 's' }).state).toBe(
      'building',
    );
    expect(buildDisplay({ ...base, ...site, state: 'failed', finishedAt: 'f' })).toEqual({
      state: 'failed',
      at: 'f',
    });
    expect(buildDisplay({ ...base, ...site, state: 'success', finishedAt: 'f' }).at).toBe('f');
  });
});
