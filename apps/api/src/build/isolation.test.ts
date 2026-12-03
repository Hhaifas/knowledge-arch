import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadEnv } from '../env.ts';
import { WorkspaceStorage } from '../git/storage.ts';
import { createHarness, type Harness, type TestUser } from '../test/harness.ts';
import { createDocusaurusRunner, isBuildApproved, prepareWorkDir } from './docusaurus-runner.ts';

describe('kebijakan persetujuan build (SPEC 8)', () => {
  it('null = semua boleh; daftar = hanya ID itu', () => {
    expect(isBuildApproved(null, 'a')).toBe(true);
    expect(isBuildApproved(['a'], 'a')).toBe(true);
    expect(isBuildApproved(['a'], 'b')).toBe(false);
    expect(isBuildApproved([], 'a')).toBe(false);
  });

  it('default: wajib disetujui di produksi, tidak di dev', () => {
    const secret = { BETTER_AUTH_SECRET: 'x'.repeat(40) };
    expect(loadEnv({ ...secret, NODE_ENV: 'production' }).BUILD_REQUIRE_APPROVAL).toBe(true);
    expect(loadEnv({ ...secret, NODE_ENV: 'development' }).BUILD_REQUIRE_APPROVAL).toBe(false);
    const explicit = loadEnv({
      ...secret,
      NODE_ENV: 'production',
      BUILD_REQUIRE_APPROVAL: 'false',
      BUILD_APPROVED_WORKSPACES: ' a , b ,',
    });
    expect(explicit.BUILD_REQUIRE_APPROVAL).toBe(false);
    expect(explicit.BUILD_APPROVED_WORKSPACES).toEqual(['a', 'b']);
  });

  it('folder kerja build memutus scope "type": "module" repo (D-067)', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ka-work-'));
    try {
      const workDir = path.join(dir, '.work', 'ws');
      await mkdir(workDir, { recursive: true });
      await writeFile(path.join(workDir, 'sisa.txt'), 'build lama');
      await prepareWorkDir(workDir);
      expect(await readdir(workDir)).toEqual(['package.json']);
      expect(JSON.parse(await readFile(path.join(workDir, 'package.json'), 'utf8'))).toEqual({});
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('runner menolak workspace yang belum disetujui sebelum menjalankan apa pun', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'ka-iso-'));
    try {
      const runner = createDocusaurusRunner({
        storage: new WorkspaceStorage(dataDir),
        readerDir: path.resolve(import.meta.dirname, '../../../reader'),
        sitesDir: path.join(dataDir, 'sites'),
        timeoutMs: 1000,
        maxMemoryMb: 256,
        faster: true,
        ssgWorkers: 1,
        approved: ['lain'],
      });
      await expect(runner('00000000-0000-4000-8000-000000000000')).rejects.toThrow(/disetujui/);
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});

describe('endpoint build dengan persetujuan', () => {
  let h: Harness;
  let owner: TestUser;

  beforeAll(async () => {
    h = await createHarness({ BUILD_REQUIRE_APPROVAL: 'true', BUILD_APPROVED_WORKSPACES: '' });
    owner = await h.signUp('Owner');
  });

  afterAll(async () => {
    await h?.cleanup();
  });

  it('workspace belum disetujui → 403 build_not_approved', async () => {
    const ws = (await h.request('POST', '/workspaces', { user: owner, body: { name: 'B' } })).json
      .id as string;
    const res = await h.request('POST', `/workspaces/${ws}/build`, { user: owner });
    expect(res).toMatchObject({ status: 403, json: { error: 'build_not_approved' } });
  });
});
