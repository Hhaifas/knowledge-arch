import { describe, expect, it } from 'vitest';
import { checkStart, checkStudioBuild, type StartContext } from './prod-preflight.ts';

const SECRET = 'a'.repeat(32);
const ready: StartContext = {
  target: 'all',
  studioBuilt: true,
  studioBuiltWith: {},
  gitAvailable: true,
};

describe('checkStart', () => {
  it('lolos bila env wajib terisi', () => {
    const result = checkStart(
      { BETTER_AUTH_SECRET: SECRET, BUILD_APPROVED_WORKSPACES: 'ws-1' },
      ready,
    );
    expect(result.errors).toEqual([]);
  });

  it('mengumpulkan semua masalah sekaligus', () => {
    const result = checkStart(
      {},
      { ...ready, studioBuilt: false, studioBuiltWith: null, gitAvailable: false },
    );
    expect(result.errors).toHaveLength(4);
    expect(result.errors.join('\n')).toMatch(/BUILD_APPROVED_WORKSPACES kosong/);
    expect(result.errors.join('\n')).toMatch(/BETTER_AUTH_SECRET kosong/);
    expect(result.errors.join('\n')).toMatch(/git/);
    expect(result.errors.join('\n')).toMatch(/pnpm build:prod/);
  });

  it('menolak secret pendek dan daftar workspace kosong', () => {
    expect(checkStart({ BETTER_AUTH_SECRET: 'pendek' }, ready).errors[0]).toMatch(
      /BETTER_AUTH_SECRET/,
    );
    const result = checkStart({ BETTER_AUTH_SECRET: SECRET }, ready);
    expect(result.errors).toEqual([expect.stringMatching(/BUILD_APPROVED_WORKSPACES kosong/)]);
  });

  it('memaksa NODE_ENV=production meski .env berisi development', () => {
    const result = checkStart({ NODE_ENV: 'development', BETTER_AUTH_SECRET: SECRET }, ready);
    expect(result.errors.join('\n')).toMatch(/BUILD_APPROVED_WORKSPACES/);
  });

  it('BUILD_BASE_URL dengan ID tetap diberi peringatan khusus, nilai lain peringatan umum', () => {
    const env = { BETTER_AUTH_SECRET: SECRET, BUILD_APPROVED_WORKSPACES: 'ws-1' };
    const fixed = checkStart({ ...env, BUILD_BASE_URL: '/sites/ws-1/' }, ready);
    expect(fixed.warnings.join('\n')).toMatch(/berisi ID tetap/);
    const root = checkStart({ ...env, BUILD_BASE_URL: '/' }, ready);
    expect(root.warnings.join('\n')).toMatch(/kehilangan aset/);
    const ok = checkStart(env, ready);
    expect(ok.warnings.join('\n')).not.toMatch(/BUILD_BASE_URL/);
  });

  it('BUILD_REQUIRE_APPROVAL=false hanya peringatan', () => {
    const result = checkStart(
      { BETTER_AUTH_SECRET: SECRET, BUILD_REQUIRE_APPROVAL: 'false' },
      ready,
    );
    expect(result.errors).toEqual([]);
    expect(result.warnings.join('\n')).toMatch(/BUILD_REQUIRE_APPROVAL=false/);
  });

  it('start:studio tidak butuh env API, start:api tidak butuh build studio', () => {
    expect(checkStart({}, { ...ready, target: 'studio', gitAvailable: false }).errors).toEqual([]);
    const api = checkStart(
      { BETTER_AUTH_SECRET: SECRET, BUILD_APPROVED_WORKSPACES: 'ws-1' },
      { ...ready, target: 'api', studioBuilt: false },
    );
    expect(api.errors).toEqual([]);
  });

  it('memperingatkan nilai NEXT_PUBLIC_* yang berubah sejak build', () => {
    const result = checkStart(
      { NEXT_PUBLIC_READER_URL: 'https://docs.contoh.id' },
      { ...ready, target: 'studio', studioBuiltWith: {} },
    );
    expect(result.warnings.join('\n')).toMatch(/NEXT_PUBLIC_READER_URL berubah/);
  });

  it('NEXT_PUBLIC_READER_URL tanpa {id} diberi peringatan (semua workspace ke satu situs)', () => {
    const fixed = checkStart(
      { NEXT_PUBLIC_READER_URL: 'http://localhost:3003/sites/ws-1' },
      { ...ready, target: 'studio', studioBuiltWith: null },
    );
    expect(fixed.warnings.join('\n')).toMatch(/tidak memuat \{id\}/);
    const ok = checkStart(
      { NEXT_PUBLIC_READER_URL: 'http://localhost:3003/sites/{id}' },
      { ...ready, target: 'studio', studioBuiltWith: null },
    );
    expect(ok.warnings.join('\n')).not.toMatch(/tidak memuat/);
  });

  it('workspace yang belum disetujui build disebutkan namanya', () => {
    const env = { BETTER_AUTH_SECRET: SECRET, BUILD_APPROVED_WORKSPACES: 'ws-1' };
    const result = checkStart(env, { ...ready, workspaceIds: () => ['ws-1', 'ws-2'] });
    expect(result.warnings.join('\n')).toMatch(/Workspace ws-2 tidak ada di BUILD_APPROVED/);
    const all = checkStart(env, { ...ready, workspaceIds: () => ['ws-1'] });
    expect(all.warnings.join('\n')).not.toMatch(/tidak ada di BUILD_APPROVED/);
  });
});

describe('checkStudioBuild', () => {
  it('menolak origin preview yang sama dengan studio', () => {
    const result = checkStudioBuild({
      STUDIO_ORIGIN: 'http://localhost:3002',
      NEXT_PUBLIC_PREVIEW_ORIGIN: 'http://localhost:3002/',
    });
    expect(result.errors[0]).toMatch(/harus berbeda/);
  });

  it('menolak URL tidak valid', () => {
    expect(checkStudioBuild({ API_ORIGIN: 'bukan-url' }).errors[0]).toMatch(/API_ORIGIN/);
  });

  it('nilai bawaan lolos dengan peringatan', () => {
    const result = checkStudioBuild({});
    expect(result.errors).toEqual([]);
    expect(result.warnings.length).toBeGreaterThan(0);
  });
});
