import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, workspaceMember } from './db/schema.ts';
import { createHarness, type Harness, type TestUser } from './test/harness.ts';

let h: Harness;
let editor: TestUser;
let viewer: TestUser;
let wsId: string;
const builds: string[] = [];

const ws = (p: string) => `/workspaces/${wsId}${p}`;
const enc = encodeURIComponent;

const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

beforeAll(async () => {
  h = await createHarness({}, (workspaceId) => {
    builds.push(workspaceId);
    return Promise.resolve({ commit: 'test' });
  });
  editor = await h.signUp('Editor');
  viewer = await h.signUp('Viewer');
  const res = await h.request('POST', '/workspaces', { user: editor, body: { name: 'Versi' } });
  wsId = res.json.id;
  await h.services.db
    .insert(workspaceMember)
    .values({ workspaceId: wsId, userId: viewer.id, role: 'viewer' });
});

afterAll(async () => {
  await h?.cleanup();
});

async function put(path: string, content: string, branch = 'main') {
  const current = await h.request('GET', ws(`/files/${path}?ref=${enc(branch)}`), { user: editor });
  const res = await h.request('PUT', ws(`/files/${path}`), {
    user: editor,
    body: { branch, content, baseSha: current.status === 200 ? current.json.sha : null },
  });
  expect(res.status).toBe(200);
  return res.json as { commit: string; sha: string };
}

function upload(user: TestUser, file: File, dir = 'docs/assets') {
  const form = new FormData();
  form.set('file', file);
  form.set('dir', dir);
  return h.app.request(ws('/assets'), {
    method: 'POST',
    headers: { Cookie: user.cookie, Origin: h.env.STUDIO_ORIGIN },
    body: form,
  });
}

describe('riwayat, blame, diff, restore', () => {
  it('riwayat file, isi versi lama, lalu restore', async () => {
    const v1 = await put('docs/catatan.md', '# Versi 1\n');
    const v2 = await put('docs/catatan.md', '# Versi 2\n');

    const history = await h.request('GET', ws('/history?path=docs/catatan.md'), { user: viewer });
    expect(history.status).toBe(200);
    expect(history.json.entries.map((e: { commit: string }) => e.commit)).toEqual([
      v2.commit,
      v1.commit,
    ]);
    expect(history.json.entries[0]).toMatchObject({
      path: 'docs/catatan.md',
      status: 'modified',
      author: { name: 'Editor' },
    });

    const old = await h.request('GET', ws(`/files/docs/catatan.md?ref=${v1.commit}`), {
      user: viewer,
    });
    expect(old.json.content).toBe('# Versi 1\n');

    const diff = await h.request('GET', ws(`/diff?from=${v1.commit}&to=${v2.commit}`), {
      user: viewer,
    });
    expect(diff.json.files).toEqual([{ status: 'modified', path: 'docs/catatan.md' }]);

    const blame = await h.request('GET', ws('/blame?path=docs/catatan.md'), { user: viewer });
    expect(blame.json.ranges).toEqual([{ start: 1, count: 1, commit: v2.commit }]);
    expect(blame.json.commits[0]).toMatchObject({ commit: v2.commit, subject: expect.any(String) });

    const denied = await h.request('POST', ws('/files:restore'), {
      user: viewer,
      body: { path: 'docs/catatan.md', from: v1.commit, baseSha: v2.sha },
    });
    expect(denied.status).toBe(403);

    const restored = await h.request('POST', ws('/files:restore'), {
      user: editor,
      body: { path: 'docs/catatan.md', from: v1.commit, baseSha: v2.sha },
    });
    expect(restored.status).toBe(200);
    expect(restored.json.changed).toBe(true);
    const now = await h.request('GET', ws('/files/docs/catatan.md'), { user: viewer });
    expect(now.json.content).toBe('# Versi 1\n');

    const stale = await h.request('POST', ws('/files:restore'), {
      user: editor,
      body: { path: 'docs/catatan.md', from: v2.commit, baseSha: v2.sha },
    });
    expect(stale).toMatchObject({ status: 409, json: { error: 'conflict' } });
  });

  it('validasi query', async () => {
    const bad = await h.request('GET', ws('/history?path=../x'), { user: viewer });
    expect(bad).toMatchObject({ status: 400, json: { error: 'unsafe_path' } });
    const badRef = await h.request('GET', ws('/diff?from=main&to=..'), { user: viewer });
    expect(badRef.status).toBe(400);
  });
});

describe('branch dan publish', () => {
  it('alur draf: buat branch, edit, diff, publish, build', async () => {
    const created = await h.request('POST', ws('/branches'), {
      user: editor,
      body: { name: 'draf/bab-2' },
    });
    expect(created.status).toBe(201);
    const viewerCreate = await h.request('POST', ws('/branches'), {
      user: viewer,
      body: { name: 'x' },
    });
    expect(viewerCreate.status).toBe(403);

    await put('docs/bab-2.md', '# Bab 2\n', 'draf/bab-2');
    const main = await h.request('GET', ws('/files/docs/bab-2.md'), { user: viewer });
    expect(main.status).toBe(404);

    const list = await h.request('GET', ws('/branches'), { user: viewer });
    expect(list.json.branches.map((b: { name: string }) => b.name)).toEqual(['main', 'draf/bab-2']);
    const branch = list.json.branches[1];
    expect(branch).toMatchObject({ ahead: 1, behind: 0 });

    const diff = await h.request(
      'GET',
      ws(`/diff?from=${branch.mergeBase}&to=${enc(branch.name)}`),
      {
        user: viewer,
      },
    );
    expect(diff.json.files).toEqual([{ status: 'added', path: 'docs/bab-2.md' }]);

    const publish = (user: TestUser) =>
      h.request('POST', ws(`/branches/${enc('draf/bab-2')}/publish`), {
        user,
        body: { expected: branch.commit, deleteBranch: true },
      });
    expect((await publish(viewer)).status).toBe(403);
    const published = await publish(editor);
    expect(published.status).toBe(200);
    expect(published.json).toMatchObject({
      files: [{ status: 'added', path: 'docs/bab-2.md' }],
      branchDeleted: true,
      build: { workspaceId: wsId },
    });
    const now = await h.request('GET', ws('/files/docs/bab-2.md'), { user: viewer });
    expect(now.json.content).toBe('# Bab 2\n');
    await expect.poll(() => builds.includes(wsId)).toBe(true);

    const actions = (await h.services.db.select().from(auditLog)).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['branch.create', 'branch.publish']));
  });

  it('konflik merge → 409 dengan daftar file', async () => {
    await h.request('POST', ws('/branches'), { user: editor, body: { name: 'konflik' } });
    await put('docs/catatan.md', 'versi branch\n', 'konflik');
    await put('docs/catatan.md', 'versi main\n');
    const list = await h.request('GET', ws('/branches'), { user: editor });
    const branch = list.json.branches.find((b: { name: string }) => b.name === 'konflik');
    const res = await h.request('POST', ws('/branches/konflik/publish'), {
      user: editor,
      body: { expected: branch.commit },
    });
    expect(res).toMatchObject({
      status: 409,
      json: { error: 'merge_conflict', paths: ['docs/catatan.md'] },
    });

    const del = await h.request('DELETE', ws(`/branches/konflik?expected=${branch.commit}`), {
      user: editor,
    });
    expect(del.status).toBe(200);
    const delMain = await h.request('DELETE', ws(`/branches/main?expected=${branch.commit}`), {
      user: editor,
    });
    expect(delMain).toMatchObject({ status: 400, json: { error: 'protected_branch' } });
  });
});

describe('aset', () => {
  it('unggah gambar: nama aman dan unik, bisa dibaca mentah', async () => {
    const first = await upload(editor, new File([PNG], 'Diagram Arsitektur.PNG'));
    expect(first.status).toBe(201);
    const body = (await first.json()) as { path: string; contentType: string };
    expect(body).toMatchObject({
      path: 'docs/assets/diagram-arsitektur.png',
      contentType: 'image/png',
    });
    const second = (await (
      await upload(editor, new File([PNG], 'diagram arsitektur.png'))
    ).json()) as {
      path: string;
    };
    expect(second.path).toBe('docs/assets/diagram-arsitektur-1.png');

    const raw = await h.app.request(ws(`/raw/${body.path}`), {
      headers: { Cookie: viewer.cookie },
    });
    expect(raw.status).toBe(200);
    expect(raw.headers.get('content-type')).toBe('image/png');
    expect(raw.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await raw.arrayBuffer())).toEqual(PNG);
  });

  it('menolak tipe yang tidak diizinkan, viewer, dan file terlalu besar', async () => {
    const svg = await upload(editor, new File(['<svg onload="alert(1)"></svg>'], 'x.png'));
    expect(svg.status).toBe(415);
    expect((await upload(viewer, new File([PNG], 'a.png'))).status).toBe(403);
    const bad = await upload(editor, new File([PNG], 'a.png'), '../luar');
    expect(bad.status).toBe(400);

    const big = new Uint8Array(h.env.ASSET_MAX_BYTES + 1);
    big.set(PNG);
    expect((await upload(editor, new File([big], 'besar.png'))).status).toBe(413);

    // Endpoint mentah tidak menyajikan file non-gambar (mis. markdown/HTML).
    const raw = await h.app.request(ws('/raw/docs/catatan.md'), {
      headers: { Cookie: viewer.cookie },
    });
    expect(raw.status).toBe(415);
  });
});

describe('openapi', () => {
  it('memuat endpoint Fase 4', async () => {
    const res = await h.request('GET', '/openapi.json');
    expect(Object.keys(res.json.paths)).toEqual(
      expect.arrayContaining([
        '/workspaces/{id}/history',
        '/workspaces/{id}/diff',
        '/workspaces/{id}/blame',
        '/workspaces/{id}/files:restore',
        '/workspaces/{id}/branches',
        '/workspaces/{id}/branches/{name}',
        '/workspaces/{id}/branches/{name}/publish',
        '/workspaces/{id}/assets',
        '/workspaces/{id}/raw/{path}',
      ]),
    );
  });
});
