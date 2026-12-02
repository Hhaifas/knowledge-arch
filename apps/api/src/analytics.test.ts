import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activityKind, dayRange, prunePageViews } from './analytics/service.ts';
import { audit } from './audit.ts';
import { pageView, workspaceMember } from './db/schema.ts';
import { createHarness, type Harness, type TestUser } from './test/harness.ts';

let h: Harness;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let wsId: string;

const ws = (p: string) => `/workspaces/${wsId}${p}`;
const DAY = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  h = await createHarness();
  editor = await h.signUp('Editor');
  viewer = await h.signUp('Viewer');
  outsider = await h.signUp('Orang Luar');
  const res = await h.request('POST', '/workspaces', { user: editor, body: { name: 'Analitik' } });
  wsId = res.json.id;
  await h.services.db
    .insert(workspaceMember)
    .values({ workspaceId: wsId, userId: viewer.id, role: 'viewer' });
});

afterAll(async () => {
  await h?.cleanup();
});

const hit = (site: string, origin = 'http://localhost:4000') =>
  h.app.request('http://localhost:4000/__ka/hit', {
    method: 'POST',
    headers: { Origin: origin, 'User-Agent': 'Mozilla/5.0 Firefox/140.0' },
    body: JSON.stringify({ site, path: '/intro', source: 'docs/intro.md' }),
  });

describe('POST /__ka/hit di API', () => {
  it('menyimpan kunjungan untuk workspace yang ada, tanpa IP', async () => {
    expect((await hit(wsId)).status).toBe(204);
    const rows = await h.services.db.select().from(pageView).where(eq(pageView.workspaceId, wsId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ path: '/intro', source: 'docs/intro.md', referrerHost: null });
    expect(Object.keys(rows[0] ?? {})).not.toContain('ip');
  });

  it('workspace asing dan origin asing tidak tersimpan', async () => {
    const before = (await h.services.db.select().from(pageView)).length;
    expect((await hit('0b3e4c8a-1f2d-4e5f-8a9b-0c1d2e3f4a5b')).status).toBe(204);
    expect((await hit(wsId, 'https://evil.example')).status).toBe(204);
    expect((await h.services.db.select().from(pageView)).length).toBe(before);
  });
});

describe('GET /workspaces/:id/analytics/*', () => {
  it('reader: total, harian berisi nol, halaman terpopuler, referrer', async () => {
    const now = new Date();
    await h.services.db.insert(pageView).values([
      {
        workspaceId: wsId,
        path: '/panduan',
        source: 'docs/panduan.md',
        visitor: 'a',
        createdAt: now,
      },
      {
        workspaceId: wsId,
        path: '/panduan',
        source: 'docs/panduan.md',
        visitor: 'b',
        referrerHost: 'github.com',
        createdAt: now,
      },
      {
        workspaceId: wsId,
        path: '/lama',
        visitor: 'c',
        createdAt: new Date(Date.now() - 40 * DAY),
      },
    ]);
    const res = await h.request('GET', ws('/analytics/reader?days=7'), { user: viewer });
    expect(res.status).toBe(200);
    expect(res.json.daily).toHaveLength(7);
    // 1 kunjungan dari test sebelumnya + 2 di atas; yang 40 hari lalu di luar rentang.
    expect(res.json.totals).toEqual({ views: 3, visitors: 3 });
    expect(res.json.daily.at(-1)).toMatchObject({ views: 3, visitors: 3 });
    expect(res.json.daily[0]).toMatchObject({ views: 0, visitors: 0 });
    expect(res.json.topPages[0]).toEqual({ path: '/panduan', source: 'docs/panduan.md', views: 2 });
    expect(res.json.referrers).toEqual([{ host: 'github.com', views: 1 }]);

    const wide = await h.request('GET', ws('/analytics/reader?days=90'), { user: viewer });
    expect(wide.json.totals.views).toBe(4);
    expect((await h.request('GET', ws('/analytics/reader?days=5'), { user: viewer })).status).toBe(
      400,
    );
  });

  it('aktivitas: kategori per hari, kontributor, terbaru tanpa IP', async () => {
    const put = await h.request('PUT', ws('/files/docs/catatan.md'), {
      user: editor,
      body: { content: '# Catatan\n', baseSha: null },
    });
    expect(put.status).toBe(200);
    await audit(h.services.db, {
      action: 'branch.publish',
      userId: editor.id,
      workspaceId: wsId,
      target: 'draf',
      ip: '203.0.113.9',
    });
    const res = await h.request('GET', ws('/analytics/activity'), { user: viewer });
    expect(res.status).toBe(200);
    expect(res.json.daily).toHaveLength(30);
    expect(res.json.daily.at(-1)).toMatchObject({ edits: 1, publishes: 1 });
    expect(res.json.byUser[0]).toMatchObject({ userId: editor.id, name: 'Editor' });
    expect(res.json.recent[0]).toMatchObject({ action: 'branch.publish', userName: 'Editor' });
    expect(JSON.stringify(res.json)).not.toContain('203.0.113.9');
  });

  it('konten: jumlah dokumen dan ringkasan masalah', async () => {
    const res = await h.request('GET', ws('/analytics/content'), { user: viewer });
    expect(res.status).toBe(200);
    expect(res.json.documents).toBeGreaterThanOrEqual(1);
    expect(res.json.byKind.md).toBeGreaterThanOrEqual(1);
    expect(res.json.stale).toEqual([]);
    expect(res.json.problems).toMatchObject({ total: expect.any(Number) });
  });

  it('bukan anggota mendapat 404 (keberadaan workspace disembunyikan)', async () => {
    for (const p of ['/analytics/reader', '/analytics/activity', '/analytics/content']) {
      expect((await h.request('GET', ws(p), { user: outsider })).status, p).toBe(404);
    }
  });
});

describe('helper', () => {
  it('dayRange menghitung hari UTC termasuk hari ini', () => {
    const range = dayRange(3, Date.parse('2026-12-02T23:30:00Z'));
    expect(range.days).toEqual(['2026-11-30', '2026-12-01', '2026-12-02']);
    expect(range.since.toISOString()).toBe('2026-11-30T00:00:00.000Z');
  });

  it('activityKind', () => {
    expect(activityKind('file.write')).toBe('edits');
    expect(activityKind('asset.upload')).toBe('uploads');
    expect(activityKind('build.request')).toBe('builds');
    expect(activityKind('member.add')).toBeNull();
  });

  it('retensi menghapus kunjungan lama saja', async () => {
    const before = (await h.services.db.select().from(pageView)).length;
    expect(await prunePageViews(h.services.db, 30)).toBe(1);
    expect((await h.services.db.select().from(pageView)).length).toBe(before - 1);
  });
});
