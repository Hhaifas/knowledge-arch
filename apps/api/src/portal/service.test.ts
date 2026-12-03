import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pageView } from '../db/schema.ts';
import { createHarness, type Harness, type TestUser } from '../test/harness.ts';
import { PortalService } from './service.ts';

let h: Harness;
let editor: TestUser;
let published: string;
let draft: string;
let portal: PortalService;

async function createWorkspace(name: string) {
  const res = await h.request('POST', '/workspaces', { user: editor, body: { name } });
  return res.json.id as string;
}

async function put(ws: string, file: string, content: string) {
  const res = await h.request('PUT', `/workspaces/${ws}/files/${file}`, {
    user: editor,
    body: { content, baseSha: null },
  });
  expect(res.status).toBe(200);
}

/** Tandai situs sudah dibangun (yang dicek portal: `sites/<id>/index.html`). */
async function markBuilt(ws: string) {
  const dir = path.join(h.env.DATA_DIR, 'sites', ws);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'index.html'), '<title>situs</title>');
}

beforeAll(async () => {
  h = await createHarness();
  editor = await h.signUp('Penulis Rahasia');
  published = await createWorkspace('Panduan Publik');
  draft = await createWorkspace('Draf Internal');
  await put(
    published,
    'docs/01-mulai/pasang.md',
    '# Cara pasang\n\nLangkah instalasi kubernetes.\n',
  );
  await put(published, 'docs/khusus.mdx', '---\nslug: /halaman-khusus\n---\n\n# Khusus\n');
  await put(published, 'docs/_partial.mdx', 'Potongan kubernetes\n');
  await put(draft, 'docs/rahasia.md', '# Rencana rahasia\n\nkubernetes internal\n');
  await markBuilt(published);
  portal = new PortalService({
    db: h.services.db,
    storage: h.services.storage,
    search: h.services.search,
    sitesDir: path.join(h.env.DATA_DIR, 'sites'),
  });
});

afterAll(async () => {
  await h?.cleanup();
});

describe('PortalService', () => {
  it('hanya workspace yang situsnya sudah dibangun', async () => {
    const list = await portal.publishedWorkspaces();
    expect(list.map((w) => w.id)).toEqual([published]);
    expect(list[0]).toMatchObject({ name: 'Panduan Publik', updatedAt: expect.any(String) });
    expect(list[0]?.documents).toBeGreaterThanOrEqual(2);
  });

  it('detail: URL reader menghormati prefiks angka dan slug, partial dibuang', async () => {
    const detail = await portal.workspaceDetail(published, 30);
    const byPath = new Map(detail?.documents.map((d) => [d.path, d]));
    expect(byPath.get('docs/01-mulai/pasang.md')).toMatchObject({
      title: 'Cara pasang',
      readerPath: '/mulai/pasang',
      updatedAt: expect.any(String),
    });
    expect(byPath.get('docs/khusus.mdx')?.readerPath).toBe('/halaman-khusus');
    expect(byPath.has('docs/_partial.mdx')).toBe(false);
    expect(await portal.workspaceDetail(draft, 30)).toBeNull();
  });

  it('pencarian lintas workspace terbit saja, tanpa data penulis', async () => {
    const hits = await portal.search('kubernetes');
    expect(hits.map((hit) => hit.path)).toEqual(['docs/01-mulai/pasang.md']);
    expect(hits[0]).toMatchObject({ workspaceName: 'Panduan Publik', readerPath: '/mulai/pasang' });
    const json = JSON.stringify(hits);
    expect(json).not.toContain('Penulis Rahasia');
    expect(json).not.toContain('@');
    expect(await portal.search('   ')).toEqual([]);
  });

  it('ringkasan: kunjungan dan dokumen terpopuler hanya dari workspace terbit', async () => {
    const now = new Date();
    await h.services.db.insert(pageView).values([
      {
        workspaceId: published,
        path: '/mulai/pasang',
        source: 'docs/01-mulai/pasang.md',
        visitor: 'a',
        createdAt: now,
      },
      { workspaceId: published, path: '/mulai/pasang', visitor: 'b', createdAt: now },
      { workspaceId: draft, path: '/rahasia', visitor: 'c', createdAt: now },
    ]);
    const overview = await portal.overview(7);
    expect(overview.totals).toMatchObject({ workspaces: 1, views: 2 });
    expect(overview.daily).toHaveLength(7);
    expect(overview.daily.at(-1)?.views).toBe(2);
    expect(overview.topDocuments).toEqual([
      {
        workspaceId: published,
        workspaceName: 'Panduan Publik',
        path: '/mulai/pasang',
        source: 'docs/01-mulai/pasang.md',
        views: 2,
      },
    ]);
    expect(JSON.stringify(overview)).not.toContain('Penulis Rahasia');
  });
});
