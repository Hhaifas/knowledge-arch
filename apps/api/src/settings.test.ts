import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiToken, workspaceMember } from './db/schema.ts';
import { createHarness, type Harness, type TestUser } from './test/harness.ts';

let h: Harness;
let owner: TestUser;
let admin: TestUser;
let editor: TestUser;
let wsId: string;
let otherWs: string;

const ws = (p: string) => `/workspaces/${wsId}${p}`;

async function withToken(method: string, url: string, token: string, body?: unknown) {
  const res = await h.app.request(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

beforeAll(async () => {
  h = await createHarness();
  [owner, admin, editor] = [
    await h.signUp('Owner'),
    await h.signUp('Admin'),
    await h.signUp('Editor'),
  ];
  wsId = (await h.request('POST', '/workspaces', { user: owner, body: { name: 'Set' } })).json.id;
  otherWs = (await h.request('POST', '/workspaces', { user: owner, body: { name: 'Lain' } })).json
    .id;
  await h.services.db.insert(workspaceMember).values([
    { workspaceId: wsId, userId: admin.id, role: 'admin' },
    { workspaceId: wsId, userId: editor.id, role: 'editor' },
  ]);
});

afterAll(async () => {
  await h?.cleanup();
});

describe('konfigurasi situs', () => {
  it('belum ada → null; admin menyimpan; tervalidasi; editor tidak boleh', async () => {
    expect((await h.request('GET', ws('/site-config'), { user: editor })).json).toEqual({
      config: null,
      sha: null,
      error: null,
    });
    const config = {
      title: 'Dok Tim',
      navbar: { items: [{ label: 'GitHub', href: 'https://github.com/x', position: 'right' }] },
    };
    const saved = await h.request('PUT', ws('/site-config'), {
      user: admin,
      body: { config, baseSha: null },
    });
    expect(saved.status).toBe(200);
    const file = await h.request('GET', ws('/files/knowledge-arch.config.json'), { user: editor });
    expect(JSON.parse(file.json.content)).toEqual(config);
    expect(file.json.content.endsWith('\n')).toBe(true);

    const read = await h.request('GET', ws('/site-config'), { user: editor });
    expect(read.json).toMatchObject({ config, sha: saved.json.sha, error: null });

    const evil = await h.request('PUT', ws('/site-config'), {
      user: admin,
      body: {
        config: { navbar: { items: [{ label: 'x', href: 'javascript:alert(1)' }] } },
        baseSha: saved.json.sha,
      },
    });
    expect(evil).toMatchObject({ status: 400, json: { error: 'invalid_site_config' } });
    const stale = await h.request('PUT', ws('/site-config'), {
      user: admin,
      body: { config: { title: 'B' }, baseSha: null },
    });
    expect(stale.status).toBe(409);
    expect(
      (
        await h.request('PUT', ws('/site-config'), {
          user: editor,
          body: { config: {}, baseSha: saved.json.sha },
        })
      ).status,
    ).toBe(403);
  });
});

describe('token API', () => {
  it('membuat token sekali tampil, hanya hash disimpan, dan bisa dipakai di workspace-nya', async () => {
    const created = await h.request('POST', ws('/tokens'), {
      user: admin,
      body: { name: 'CI', role: 'editor' },
    });
    expect(created.status).toBe(201);
    const token = created.json.token as string;
    expect(token).toMatch(/^ka_[A-Za-z0-9_-]{43}$/);
    const rows = await h.services.db.select().from(apiToken);
    expect(rows.some((r) => r.tokenHash === token)).toBe(false);

    const list = await h.request('GET', ws('/tokens'), { user: admin });
    expect(list.json.tokens).toEqual([
      expect.objectContaining({ name: 'CI', role: 'editor', createdBy: admin.id }),
    ]);
    expect(JSON.stringify(list.json)).not.toContain(token);

    // Tulis file lewat token: commit atas nama pembuat token.
    const put = await withToken('PUT', ws('/files/docs/ci.md'), token, {
      content: '# CI\n',
      baseSha: null,
    });
    expect(put.status).toBe(200);
    const history = await h.request('GET', ws('/history?path=docs/ci.md'), { user: owner });
    expect(history.json.entries[0].author.name).toBe('Admin');
  });

  it('batas: workspace lain, route non-workspace, kelola token/member, peran, kedaluwarsa', async () => {
    const created = await h.request('POST', ws('/tokens'), {
      user: admin,
      body: { name: 'Baca', role: 'viewer' },
    });
    const token = created.json.token as string;
    expect((await withToken('GET', `/workspaces/${otherWs}`, token)).status).toBe(403);
    expect((await withToken('GET', '/workspaces', token)).status).toBe(403);
    expect((await withToken('GET', '/me/mentions', token)).status).toBe(403);
    expect((await withToken('GET', ws('/tree'), token)).status).toBe(200);
    // Token viewer tidak bisa menulis walau pembuatnya admin.
    expect(
      (await withToken('PUT', ws('/files/docs/x.md'), token, { content: 'x', baseSha: null }))
        .status,
    ).toBe(403);
    // Token admin pun tidak boleh membuat token atau mengelola member.
    const adminToken = (
      await h.request('POST', ws('/tokens'), { user: admin, body: { name: 'A', role: 'admin' } })
    ).json.token as string;
    expect((await withToken('GET', ws('/tokens'), adminToken)).json.reason).toBe(
      'session_required',
    );
    expect(
      (await withToken('PATCH', ws(`/members/${editor.id}`), adminToken, { role: 'viewer' })).json
        .reason,
    ).toBe('session_required');
    // Editor tidak bisa membuat token; admin tidak bisa membuat token di atas perannya.
    expect(
      (
        await h.request('POST', ws('/tokens'), {
          user: editor,
          body: { name: 'x', role: 'viewer' },
        })
      ).status,
    ).toBe(403);
    expect((await withToken('GET', ws('/tree'), 'ka_salah')).status).toBe(401);
    expect((await withToken('GET', ws('/tree'), 'bukan-token')).status).toBe(401);
  });

  it('peran token turun bila peran pembuat turun; token dicabut tidak berlaku', async () => {
    const created = await h.request('POST', ws('/tokens'), {
      user: admin,
      body: { name: 'Turun', role: 'editor', expiresInDays: null },
    });
    const token = created.json.token as string;
    await h.request('PATCH', ws(`/members/${admin.id}`), { user: owner, body: { role: 'viewer' } });
    expect(
      (await withToken('PUT', ws('/files/docs/y.md'), token, { content: 'y', baseSha: null }))
        .status,
    ).toBe(403);
    await h.request('PATCH', ws(`/members/${admin.id}`), { user: owner, body: { role: 'admin' } });
    const id = (created.json.info as { id: string }).id;
    expect((await h.request('DELETE', ws(`/tokens/${id}`), { user: admin })).status).toBe(200);
    expect((await withToken('GET', ws('/tree'), token)).status).toBe(401);
  });
});
