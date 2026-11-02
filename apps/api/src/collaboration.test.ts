import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { workspaceMember } from './db/schema.ts';
import { mentionIds } from './routes/comments.ts';
import { createHarness, type Harness, type TestUser } from './test/harness.ts';

let h: Harness;
let owner: TestUser;
let admin: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let wsId: string;

const ws = (p: string) => `/workspaces/${wsId}${p}`;
const anchor = { quote: 'Halo', prefix: '# ', suffix: '\n', line: 1 };

beforeAll(async () => {
  h = await createHarness();
  [owner, admin, editor, viewer, outsider] = [
    await h.signUp('Owner'),
    await h.signUp('Admin'),
    await h.signUp('Editor'),
    await h.signUp('Viewer'),
    await h.signUp('Orang Luar'),
  ];
  const res = await h.request('POST', '/workspaces', { user: owner, body: { name: 'Kolab' } });
  wsId = res.json.id;
  await h.services.db.insert(workspaceMember).values([
    { workspaceId: wsId, userId: admin.id, role: 'admin' },
    { workspaceId: wsId, userId: editor.id, role: 'editor' },
    { workspaceId: wsId, userId: viewer.id, role: 'viewer' },
  ]);
});

afterAll(async () => {
  await h?.cleanup();
});

describe('member', () => {
  it('semua member bisa melihat daftar member; orang luar tidak', async () => {
    const res = await h.request('GET', ws('/members'), { user: viewer });
    expect(res.status).toBe(200);
    expect(res.json.members.map((m: { role: string }) => m.role).sort()).toEqual([
      'admin',
      'editor',
      'owner',
      'viewer',
    ]);
    expect((await h.request('GET', ws('/members'), { user: outsider })).status).toBe(404);
  });

  it('admin menambah, mengubah, dan mengeluarkan member (tercatat di audit)', async () => {
    const extra = await h.signUp('Tambahan');
    const add = await h.request('POST', ws('/members'), {
      user: admin,
      body: { email: extra.email.toUpperCase(), role: 'viewer' },
    });
    expect(add.status).toBe(201);
    expect(add.json).toMatchObject({ userId: extra.id, role: 'viewer' });
    expect(
      (
        await h.request('POST', ws('/members'), {
          user: admin,
          body: { email: extra.email, role: 'viewer' },
        })
      ).status,
    ).toBe(409);
    const update = await h.request('PATCH', ws(`/members/${extra.id}`), {
      user: admin,
      body: { role: 'editor' },
    });
    expect(update.json.role).toBe('editor');
    expect((await h.request('DELETE', ws(`/members/${extra.id}`), { user: admin })).status).toBe(
      200,
    );
  });

  it('email tidak terdaftar → 404; editor tidak boleh mengelola member', async () => {
    expect(
      (
        await h.request('POST', ws('/members'), {
          user: admin,
          body: { email: 'tidak-ada@example.com', role: 'viewer' },
        })
      ).json.error,
    ).toBe('user_not_found');
    expect(
      (
        await h.request('PATCH', ws(`/members/${viewer.id}`), {
          user: editor,
          body: { role: 'admin' },
        })
      ).status,
    ).toBe(403);
    expect((await h.request('DELETE', ws(`/members/${viewer.id}`), { user: editor })).status).toBe(
      403,
    );
  });

  it('hanya owner yang memberi/mencabut owner, dan owner terakhir tidak bisa dicabut', async () => {
    const promote = await h.request('PATCH', ws(`/members/${editor.id}`), {
      user: admin,
      body: { role: 'owner' },
    });
    expect(promote).toMatchObject({ status: 403, json: { reason: 'owner_only' } });
    const demoteSelf = await h.request('PATCH', ws(`/members/${owner.id}`), {
      user: owner,
      body: { role: 'admin' },
    });
    expect(demoteSelf).toMatchObject({ status: 400, json: { error: 'last_owner' } });
    expect(
      (await h.request('DELETE', ws(`/members/${owner.id}`), { user: owner })).json.error,
    ).toBe('last_owner');
  });

  it('member boleh keluar sendiri', async () => {
    const leaver = await h.signUp('Pergi');
    await h.services.db
      .insert(workspaceMember)
      .values({ workspaceId: wsId, userId: leaver.id, role: 'viewer' });
    expect((await h.request('DELETE', ws(`/members/${leaver.id}`), { user: leaver })).status).toBe(
      200,
    );
    expect((await h.request('GET', ws('/members'), { user: leaver })).status).toBe(404);
  });
});

describe('komentar', () => {
  it('mengurai token mention', () => {
    expect(mentionIds('Halo @[Budi S](user:abc) dan @[Ani](user:x-1) @[Budi](user:abc)')).toEqual([
      'abc',
      'x-1',
    ]);
    expect(mentionIds('email@contoh.com @Budi')).toEqual([]);
  });

  it('viewer berkomentar dengan jangkar; balasan; mention hanya untuk member', async () => {
    const thread = await h.request('POST', ws('/comments'), {
      user: viewer,
      body: {
        path: 'docs/intro.md',
        body: `Tolong cek @[Editor](user:${editor.id}) dan @[Luar](user:${outsider.id})`,
        anchor,
      },
    });
    expect(thread.status).toBe(201);
    expect(thread.json).toMatchObject({
      path: 'docs/intro.md',
      branch: 'main',
      anchor,
      mentions: [editor.id],
      author: { id: viewer.id, name: 'Viewer' },
      resolvedAt: null,
    });
    const reply = await h.request('POST', ws('/comments'), {
      user: editor,
      body: { path: 'docs/intro.md', body: 'Sudah', parentId: thread.json.id },
    });
    expect(reply.status).toBe(201);
    // Balasan tidak boleh bersarang atau berpindah file.
    const nested = await h.request('POST', ws('/comments'), {
      user: editor,
      body: { path: 'docs/intro.md', body: 'x', parentId: reply.json.id },
    });
    expect(nested.json.error).toBe('invalid_parent');

    const list = await h.request('GET', ws('/comments?path=docs/intro.md'), { user: viewer });
    expect(list.json.comments.map((c: { id: string }) => c.id)).toEqual([
      thread.json.id,
      reply.json.id,
    ]);
  });

  it('mention tampil di kotak masuk sampai thread selesai', async () => {
    const thread = await h.request('POST', ws('/comments'), {
      user: owner,
      body: { path: 'docs/a.md', body: `@[Admin](user:${admin.id}) lihat ini`, anchor },
    });
    const inbox = await h.request('GET', '/me/mentions', { user: admin });
    expect(inbox.status).toBe(200);
    expect(inbox.json.mentions[0]).toMatchObject({
      workspaceId: wsId,
      workspaceName: 'Kolab',
      comment: { id: thread.json.id },
    });
    await h.request('PATCH', ws(`/comments/${thread.json.id}`), {
      user: editor,
      body: { resolved: true },
    });
    const after = await h.request('GET', '/me/mentions', { user: admin });
    expect(after.json.mentions.map((m: { comment: { id: string } }) => m.comment.id)).not.toContain(
      thread.json.id,
    );
    expect((await h.request('GET', '/me/mentions')).status).toBe(401);
  });

  it('hak ubah, selesai, dan hapus', async () => {
    const thread = await h.request('POST', ws('/comments'), {
      user: editor,
      body: { path: 'docs/b.md', body: 'awal', anchor },
    });
    const id = thread.json.id;
    expect(
      (await h.request('PATCH', ws(`/comments/${id}`), { user: viewer, body: { body: 'ubah' } }))
        .status,
    ).toBe(403);
    // Viewer bukan penulis thread dan tidak punya comment:moderate.
    expect(
      (await h.request('PATCH', ws(`/comments/${id}`), { user: viewer, body: { resolved: true } }))
        .status,
    ).toBe(403);
    const edited = await h.request('PATCH', ws(`/comments/${id}`), {
      user: editor,
      body: { body: 'diubah' },
    });
    expect(edited.json.body).toBe('diubah');
    expect((await h.request('DELETE', ws(`/comments/${id}`), { user: viewer })).status).toBe(403);
    expect((await h.request('DELETE', ws(`/comments/${id}`), { user: admin })).status).toBe(200);
    const list = await h.request('GET', ws('/comments?path=docs/b.md'), { user: editor });
    expect(list.json.comments).toEqual([]);
  });

  it('path tidak aman ditolak; orang luar tidak bisa membaca', async () => {
    const bad = await h.request('POST', ws('/comments'), {
      user: editor,
      body: { path: '../x.md', body: 'x' },
    });
    expect(bad.status).toBe(400);
    expect(
      (await h.request('GET', ws('/comments?path=docs/intro.md'), { user: outsider })).status,
    ).toBe(404);
  });
});
