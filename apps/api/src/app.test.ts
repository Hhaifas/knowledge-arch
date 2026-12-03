import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, workspaceMember } from './db/schema.ts';
import { loadEnv } from './env.ts';
import { gitAt } from './git/git-env.ts';
import { createHarness, type Harness, type TestUser } from './test/harness.ts';

let h: Harness;
let owner: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let wsId: string;

const file = (p: string) => `/workspaces/${wsId}/files/${p}`;

beforeAll(async () => {
  h = await createHarness();
  [owner, editor, viewer, outsider] = [
    await h.signUp('Owner'),
    await h.signUp('Editor'),
    await h.signUp('Viewer'),
    await h.signUp('Orang Luar'),
  ];
  const res = await h.request('POST', '/workspaces', { user: owner, body: { name: 'Dok Tim' } });
  expect(res.status).toBe(201);
  wsId = res.json.id;
  await h.services.db.insert(workspaceMember).values([
    { workspaceId: wsId, userId: editor.id, role: 'editor' },
    { workspaceId: wsId, userId: viewer.id, role: 'viewer' },
  ]);
});

afterAll(async () => {
  await h?.cleanup();
});

describe('dasar', () => {
  it('GET /health', async () => {
    const res = await h.request('GET', '/health');
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ status: 'ok' });
  });

  it('CORS hanya untuk origin studio', async () => {
    const ok = await h.request('GET', '/health', { headers: { Origin: 'http://localhost:3002' } });
    expect(ok.headers.get('access-control-allow-origin')).toBe('http://localhost:3002');
    const bad = await h.request('GET', '/health', { headers: { Origin: 'http://evil.example' } });
    expect(bad.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('route tidak dikenal → 404 JSON', async () => {
    expect(await h.request('GET', '/tidak-ada')).toMatchObject({
      status: 404,
      json: { error: 'not_found' },
    });
  });

  it('OpenAPI memuat endpoint utama dengan path wildcard yang rapi', async () => {
    const res = await h.request('GET', '/openapi.json');
    expect(res.status).toBe(200);
    const paths = Object.keys(res.json.paths);
    expect(paths).toEqual(
      expect.arrayContaining([
        '/workspaces',
        '/workspaces/{id}',
        '/workspaces/{id}/tree',
        '/workspaces/{id}/files/{path}',
        '/workspaces/{id}/files:move',
        '/workspaces/{id}/files:copy',
        '/workspaces/{id}/build',
        '/workspaces/{id}/build/status',
      ]),
    );
  });
});

describe('env', () => {
  it('default: port 4000, PGlite di DATA_DIR/db', () => {
    const env = loadEnv({ DATA_DIR: 'tmp-data' });
    expect(env.API_PORT).toBe(4000);
    expect(env.DATABASE_URL).toBe(`pglite://${path.resolve('tmp-data', 'db')}`);
  });

  it('produksi wajib BETTER_AUTH_SECRET', () => {
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow(/BETTER_AUTH_SECRET/);
  });

  it('menolak port tidak valid', () => {
    expect(() => loadEnv({ API_PORT: 'abc' })).toThrow(/env tidak valid/);
  });
});

describe('workspace', () => {
  it('pembuat menjadi owner; repo punya commit awal atas nama pembuat', async () => {
    const res = await h.request('GET', `/workspaces/${wsId}`, { user: owner });
    expect(res.json).toMatchObject({ name: 'Dok Tim', role: 'owner' });
    const { gitDir, worktree } = h.services.storage.paths(wsId);
    const log = await gitAt(gitDir).raw(['log', '--format=%an', 'main']);
    expect(log.trim()).toBe('Owner');
    expect(await readFile(path.join(worktree, 'docs', 'intro.md'), 'utf8')).toContain('# Dok Tim');
  });

  it('daftar workspace hanya berisi milik user', async () => {
    expect((await h.request('GET', '/workspaces', { user: viewer })).json.workspaces).toHaveLength(
      1,
    );
    expect((await h.request('GET', '/workspaces', { user: outsider })).json.workspaces).toEqual([]);
  });

  it('validasi input → 400 dengan daftar masalah', async () => {
    const res = await h.request('POST', '/workspaces', { user: owner, body: { name: '' } });
    expect(res.status).toBe(400);
    expect(res.json.error).toBe('validation_error');
  });

  it('slug duplikat → 409', async () => {
    const body = { name: 'Satu', slug: 'slug-unik' };
    expect((await h.request('POST', '/workspaces', { user: owner, body })).status).toBe(201);
    expect((await h.request('POST', '/workspaces', { user: owner, body })).status).toBe(409);
  });
});

describe('file CRUD menghasilkan commit Git valid', () => {
  it('buat → baca → ubah → pindah → hapus', async () => {
    const created = await h.request('PUT', file('docs/panduan/mulai.md'), {
      user: editor,
      body: { content: '# Mulai\n', baseSha: null },
    });
    expect(created.status).toBe(200);
    expect(created.json).toMatchObject({ changed: true, path: 'docs/panduan/mulai.md' });

    const read = await h.request('GET', `${file('docs/panduan/mulai.md')}?ref=main`, {
      user: viewer,
    });
    expect(read.json).toMatchObject({
      content: '# Mulai\n',
      encoding: 'utf-8',
      sha: created.json.sha,
    });

    const updated = await h.request('PUT', file('docs/panduan/mulai.md'), {
      user: editor,
      body: { content: '# Mulai cepat\n', baseSha: read.json.sha, message: 'docs: judul baru' },
    });
    expect(updated.status).toBe(200);

    const moved = await h.request('POST', `/workspaces/${wsId}/files:move`, {
      user: editor,
      body: { from: 'docs/panduan', to: 'docs/tutorial' },
    });
    expect(moved.status).toBe(200);

    const tree = await h.request('GET', `/workspaces/${wsId}/tree`, { user: viewer });
    const paths = tree.json.entries.map((e: { path: string }) => e.path);
    expect(paths).toContain('docs/tutorial/mulai.md');
    expect(paths).not.toContain('docs/panduan/mulai.md');

    const current = await h.request('GET', file('docs/tutorial/mulai.md'), { user: viewer });
    const deleted = await h.request(
      'DELETE',
      `${file('docs/tutorial/mulai.md')}?baseSha=${current.json.sha}`,
      { user: editor },
    );
    expect(deleted.status).toBe(200);

    const { gitDir } = h.services.storage.paths(wsId);
    const git = gitAt(gitDir);
    const subjects = (await git.raw(['log', '--format=%an|%s', '-4', 'main'])).trim().split('\n');
    expect(subjects).toEqual([
      'Editor|docs: hapus docs/tutorial/mulai.md',
      'Editor|docs: pindah docs/panduan → docs/tutorial',
      'Editor|docs: judul baru',
      'Editor|docs: tambah docs/panduan/mulai.md',
    ]);
    await expect(git.raw(['fsck', '--strict', '--no-progress'])).resolves.toBeDefined();
  });

  it('path dengan spasi dan unicode lewat URL ter-encode', async () => {
    const p = 'docs/catatan rapat ü.md';
    const res = await h.request('PUT', file(encodeURIComponent(p).replaceAll('%2F', '/')), {
      user: editor,
      body: { content: 'isi', baseSha: null },
    });
    expect(res.status).toBe(200);
    expect(res.json.path).toBe(p);
  });

  it('file biner dikirim dan dibaca sebagai base64', async () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0x00]);
    await h.request('PUT', file('static/img/titik.png'), {
      user: editor,
      body: { content: bytes.toString('base64'), encoding: 'base64', baseSha: null },
    });
    const res = await h.request('GET', file('static/img/titik.png'), { user: viewer });
    expect(res.json.encoding).toBe('base64');
    expect(Buffer.from(res.json.content, 'base64').equals(bytes)).toBe(true);
  });

  it('salin file', async () => {
    const res = await h.request('POST', `/workspaces/${wsId}/files:copy`, {
      user: editor,
      body: { from: 'docs/intro.md', to: 'docs/intro-copy.md' },
    });
    expect(res.status).toBe(200);
    expect((await h.request('GET', file('docs/intro-copy.md'), { user: viewer })).status).toBe(200);
  });

  it('file tidak ada → 404; ref tidak ada → 404; ref tidak valid → 400', async () => {
    expect((await h.request('GET', file('docs/tidak-ada.md'), { user: viewer })).status).toBe(404);
    expect(
      (await h.request('GET', `${file('docs/intro.md')}?ref=draft`, { user: viewer })).status,
    ).toBe(404);
    expect(
      (await h.request('GET', `${file('docs/intro.md')}?ref=a..b`, { user: viewer })).status,
    ).toBe(400);
  });
});

describe('deteksi konflik', () => {
  it('simpan dengan baseSha usang → 409 berisi currentSha, isi tidak tertimpa', async () => {
    const original = await h.request('GET', file('docs/intro.md'), { user: owner });
    const first = await h.request('PUT', file('docs/intro.md'), {
      user: owner,
      body: { content: 'versi owner\n', baseSha: original.json.sha },
    });
    expect(first.status).toBe(200);

    const second = await h.request('PUT', file('docs/intro.md'), {
      user: editor,
      body: { content: 'versi editor\n', baseSha: original.json.sha },
    });
    expect(second.status).toBe(409);
    expect(second.json).toMatchObject({
      error: 'conflict',
      path: 'docs/intro.md',
      expectedSha: original.json.sha,
      currentSha: first.json.sha,
    });
    const now = await h.request('GET', file('docs/intro.md'), { user: viewer });
    expect(now.json.content).toBe('versi owner\n');
  });

  it('membuat file yang sudah ada (baseSha null) → 409', async () => {
    const res = await h.request('PUT', file('docs/intro.md'), {
      user: editor,
      body: { content: 'timpa', baseSha: null },
    });
    expect(res.status).toBe(409);
  });

  it('hapus tanpa baseSha → 400; baseSha usang → 409', async () => {
    expect((await h.request('DELETE', file('docs/intro.md'), { user: editor })).status).toBe(400);
    const stale = await h.request('DELETE', `${file('docs/intro.md')}?baseSha=${'a'.repeat(40)}`, {
      user: editor,
    });
    expect(stale.status).toBe(409);
  });
});

describe('path-safety di endpoint', () => {
  it.each([
    ['..%2F..%2Fsecret.md', 'traversal'],
    ['docs%2F..%2F..%2Fsecret.md', 'traversal'],
    ['docs%5C..%5Csecret.md', 'backslash'],
    ['.git%2Fconfig', 'reserved_segment'],
    ['docs%2Fnul.md', 'windows_reserved'],
  ])('menolak %s → 400 (%s)', async (encoded, reason) => {
    const res = await h.request('PUT', `/workspaces/${wsId}/files/${encoded}`, {
      user: editor,
      body: { content: 'x', baseSha: null },
    });
    expect(res.status).toBe(400);
    expect(res.json).toMatchObject({ error: 'unsafe_path', reason });
  });

  it('menolak traversal pada move', async () => {
    const res = await h.request('POST', `/workspaces/${wsId}/files:move`, {
      user: editor,
      body: { from: 'docs/intro.md', to: '../../luar.md' },
    });
    expect(res.status).toBe(400);
  });
});

describe('RBAC di setiap endpoint', () => {
  it('tanpa login → 401', async () => {
    expect((await h.request('GET', '/workspaces')).status).toBe(401);
    expect((await h.request('GET', `/workspaces/${wsId}/tree`)).status).toBe(401);
    expect((await h.request('GET', file('docs/intro.md'))).status).toBe(401);
  });

  it('bukan member → 404 (keberadaan workspace tidak bocor)', async () => {
    for (const url of [`/workspaces/${wsId}`, `/workspaces/${wsId}/tree`, file('docs/intro.md')]) {
      expect((await h.request('GET', url, { user: outsider })).status).toBe(404);
    }
  });

  it('viewer boleh membaca tetapi tidak menulis', async () => {
    expect((await h.request('GET', `/workspaces/${wsId}/tree`, { user: viewer })).status).toBe(200);
    const put = await h.request('PUT', file('docs/viewer.md'), {
      user: viewer,
      body: { content: 'x', baseSha: null },
    });
    expect(put.status).toBe(403);
    expect(put.json).toMatchObject({ error: 'forbidden', role: 'viewer', required: 'file:write' });
    const move = await h.request('POST', `/workspaces/${wsId}/files:copy`, {
      user: viewer,
      body: { from: 'docs/intro.md', to: 'docs/x.md' },
    });
    expect(move.status).toBe(403);
  });

  it('editor tidak boleh mengubah atau menghapus workspace', async () => {
    const patch = await h.request('PATCH', `/workspaces/${wsId}`, {
      user: editor,
      body: { name: 'Baru' },
    });
    expect(patch.status).toBe(403);
    expect((await h.request('DELETE', `/workspaces/${wsId}`, { user: editor })).status).toBe(403);
  });

  it('owner boleh mengubah nama', async () => {
    const res = await h.request('PATCH', `/workspaces/${wsId}`, {
      user: owner,
      body: { name: 'Dok Tim v2' },
    });
    expect(res.status).toBe(200);
    expect(res.json.name).toBe('Dok Tim v2');
  });
});

describe('audit log', () => {
  it('mencatat aksi penting beserta pelakunya', async () => {
    const rows = await h.services.db
      .select({ action: auditLog.action, userId: auditLog.userId })
      .from(auditLog)
      .where(eq(auditLog.workspaceId, wsId));
    const actions = rows.map((r) => r.action);
    for (const a of [
      'workspace.create',
      'file.write',
      'file.move',
      'file.copy',
      'file.delete',
      'workspace.update',
    ]) {
      expect(actions).toContain(a);
    }
    expect(rows.find((r) => r.action === 'file.delete')?.userId).toBe(editor.id);
  });
});

describe('hapus workspace', () => {
  it('owner menghapus: DB dibersihkan, repo dipindah ke trash', async () => {
    const res = await h.request('POST', '/workspaces', {
      user: owner,
      body: { name: 'Sementara' },
    });
    const id = res.json.id as string;
    const { root } = h.services.storage.paths(id);
    expect((await h.request('DELETE', `/workspaces/${id}`, { user: owner })).status).toBe(200);
    expect((await h.request('GET', `/workspaces/${id}`, { user: owner })).status).toBe(404);
    const { existsSync } = await import('node:fs');
    expect(existsSync(root)).toBe(false);
    expect(existsSync(path.join(h.env.DATA_DIR, 'trash'))).toBe(true);
  });
});

describe('build reader', () => {
  it('editor meminta build (202), status berakhir success; viewer hanya boleh melihat status', async () => {
    const forbidden = await h.request('POST', `/workspaces/${wsId}/build`, { user: viewer });
    expect(forbidden.status).toBe(403);

    const requested = await h.request('POST', `/workspaces/${wsId}/build`, { user: editor });
    expect(requested.status).toBe(202);
    expect(requested.json.state).toBe('queued');

    await h.services.builds.whenIdle();
    const status = await h.request('GET', `/workspaces/${wsId}/build/status`, { user: viewer });
    expect(status.status).toBe(200);
    expect(status.json).toMatchObject({ state: 'success', lastSuccessCommit: 'test' });
    // Runner test tidak menulis situs: belum ada build di DATA_DIR/sites/<id>.
    expect(status.json.siteBuiltAt).toBeNull();

    const { mkdir, writeFile } = await import('node:fs/promises');
    const siteDir = path.join(h.env.DATA_DIR, 'sites', wsId);
    await mkdir(siteDir, { recursive: true });
    await writeFile(path.join(siteDir, 'index.html'), '<h1>situs</h1>');
    const built = await h.request('GET', `/workspaces/${wsId}/build/status`, { user: viewer });
    expect(built.json.siteBuiltAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('bukan member tidak bisa melihat status build', async () => {
    const res = await h.request('GET', `/workspaces/${wsId}/build/status`, { user: outsider });
    expect(res.status).toBe(404);
  });
});
