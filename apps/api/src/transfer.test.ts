import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { createHarness, type Harness, type TestUser } from './test/harness.ts';
import {
  ImportError,
  filesFromGithub,
  filesFromZip,
  parseGithubUrl,
  prepareFiles,
} from './workspaces/import.ts';

let h: Harness;
let user: TestUser;
let sourceRepo: string;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  h = await createHarness();
  user = await h.signUp('Importir');
  // Pengganti `git clone` untuk test (tanpa jaringan): salin folder lokal.
  sourceRepo = await mkdtemp(path.join(os.tmpdir(), 'ka-src-'));
  await writeFile(path.join(sourceRepo, 'README.md'), '# Repo\n');
  app = createApp(h.services, {
    clone: async (url, _ref, dir) => {
      expect(url).toBe('https://github.com/contoh/dok.git');
      await cp(sourceRepo, dir, { recursive: true });
    },
  });
});

afterAll(async () => {
  await rm(sourceRepo, { recursive: true, force: true });
  await h?.cleanup();
});

function zip(files: Record<string, string>): Uint8Array {
  return zipSync(Object.fromEntries(Object.entries(files).map(([p, c]) => [p, strToU8(c)])));
}

async function upload(form: FormData, cookie = user.cookie) {
  const res = await app.request('/workspaces/import', {
    method: 'POST',
    headers: { Cookie: cookie, Origin: h.env.STUDIO_ORIGIN },
    body: form,
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe('persiapan file impor', () => {
  it('membuang folder teratas, folder abaikan, dan path tidak aman', () => {
    const result = prepareFiles(
      [
        { path: 'repo-main/docs/a.md', content: Buffer.from('a') },
        { path: 'repo-main/.git/config', content: Buffer.from('x') },
        { path: 'repo-main/node_modules/x/index.js', content: Buffer.from('x') },
        { path: 'repo-main/docs/CON.md', content: Buffer.from('x') },
        { path: 'repo-main/static/img/logo.png', content: Buffer.from('png') },
      ],
      {},
    );
    expect(Object.keys(result.files).sort()).toEqual(['docs/a.md', 'static/img/logo.png']);
    expect(result.movedIntoDocs).toBe(false);
    expect(result.skipped.map((s) => s.reason).sort()).toEqual([
      'ignored',
      'ignored',
      'unsafe_path',
    ]);
  });

  it('memindah ke docs/ bila sumber tidak punya folder docs/, dan mendukung subfolder', () => {
    const flat = prepareFiles([
      { path: 'intro.md', content: Buffer.from('a') },
      { path: 'panduan/b.md', content: Buffer.from('b') },
    ]);
    expect(Object.keys(flat.files).sort()).toEqual(['docs/intro.md', 'docs/panduan/b.md']);
    expect(flat.movedIntoDocs).toBe(true);
    const sub = prepareFiles(
      [
        { path: 'website/docs/a.md', content: Buffer.from('a') },
        { path: 'src/index.ts', content: Buffer.from('x') },
      ],
      { subdir: 'website' },
    );
    expect(Object.keys(sub.files)).toEqual(['docs/a.md']);
    expect(() =>
      prepareFiles([{ path: 'a.md', content: Buffer.from('') }], { subdir: 'x' }),
    ).toThrow(ImportError);
  });

  it('ZIP: path traversal dilewati, batas ukuran dan jumlah ditegakkan', () => {
    const result = filesFromZip(
      zip({ 'docs/a.md': 'a', '../luar.md': 'x', 'docs/../../b.md': 'y' }),
    );
    expect(Object.keys(result.files)).toEqual(['docs/a.md']);
    expect(result.skipped.filter((s) => s.reason === 'unsafe_path')).toHaveLength(2);
    const limits = { maxFileBytes: 4, maxTotalBytes: 6, maxFiles: 2 };
    expect(() =>
      filesFromZip(zip({ 'a.md': 'abc', 'b.md': 'abc', 'c.md': 'a' }), { limits }),
    ).toThrow(/Lebih dari 2 file/);
    expect(() => filesFromZip(zip({ 'a.md': 'abcd', 'b.md': 'abcd' }), { limits })).toThrow(
      /melebihi batas/,
    );
    expect(() => filesFromZip(new Uint8Array([1, 2, 3]))).toThrow(/bukan ZIP/);
  });

  it('URL GitHub: hanya https://github.com/<pemilik>/<repo>', () => {
    expect(parseGithubUrl('https://github.com/facebook/docusaurus.git/')).toMatchObject({
      owner: 'facebook',
      repo: 'docusaurus',
      url: 'https://github.com/facebook/docusaurus.git',
    });
    for (const bad of [
      'http://github.com/a/b',
      'https://github.com.evil.com/a/b',
      'https://github.com/a/b/tree/main',
      'file:///etc/passwd',
      'https://github.com/a/..',
      'ssh://git@github.com/a/b',
    ]) {
      expect(() => parseGithubUrl(bad), bad).toThrow(ImportError);
    }
  });

  it('ref yang menyerupai opsi git ditolak', async () => {
    await expect(
      filesFromGithub('https://github.com/a/b', { ref: '--upload-pack=x', clone: async () => {} }),
    ).rejects.toThrow(ImportError);
  });
});

describe('endpoint import/export', () => {
  it('impor ZIP menjadi workspace baru, lalu export ZIP berisi file yang sama', async () => {
    const form = new FormData();
    form.set('name', 'Dari ZIP');
    form.set('source', 'zip');
    form.set(
      'file',
      new File([zip({ 'proyek/docs/intro.md': '# Halo\n', 'proyek/docs/b.md': 'B\n' })], 'x.zip'),
    );
    const res = await upload(form);
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ fileCount: 2, movedIntoDocs: false });
    const id = (res.json.workspace as { id: string }).id;

    const file = await h.request('GET', `/workspaces/${id}/files/docs/intro.md`, { user });
    expect(file.json.content).toBe('# Halo\n');

    const exported = await app.request(`/workspaces/${id}/export?ref=main`, {
      headers: { Cookie: user.cookie },
    });
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-type')).toBe('application/zip');
    expect(exported.headers.get('content-disposition')).toMatch(
      /attachment; filename=".*-main\.zip"/,
    );
    const entries = unzipSync(new Uint8Array(await exported.arrayBuffer()));
    // git archive juga menulis entri folder (`docs/`).
    expect(
      Object.keys(entries)
        .filter((p) => !p.endsWith('/'))
        .sort(),
    ).toEqual(['docs/b.md', 'docs/intro.md']);
  });

  it('impor repo GitHub (klon tiruan)', async () => {
    const form = new FormData();
    form.set('name', 'Dari GitHub');
    form.set('source', 'github');
    form.set('url', 'https://github.com/contoh/dok');
    const res = await upload(form);
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ fileCount: 1, movedIntoDocs: true });
  });

  it('menolak tanpa login, input salah, dan export oleh bukan member', async () => {
    const form = new FormData();
    form.set('name', 'x');
    form.set('source', 'github');
    form.set('url', 'https://gitlab.com/a/b');
    expect((await upload(form)).json.error).toBe('invalid_url');
    expect((await upload(form, '')).status).toBe(401);
    const stranger = await h.signUp('Asing');
    const list = await h.request('GET', '/workspaces', { user });
    const id = list.json.workspaces[0].id as string;
    expect((await h.request('GET', `/workspaces/${id}/export`, { user: stranger })).status).toBe(
      404,
    );
  });
});
