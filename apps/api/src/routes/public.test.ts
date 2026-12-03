import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { landingUrl } from '../build/docusaurus-runner.ts';
import { createHarness, type Harness } from '../test/harness.ts';

let h: Harness;
let published: string;

beforeAll(async () => {
  h = await createHarness();
  const editor = await h.signUp('Penulis Rahasia');
  const create = async (name: string) =>
    (await h.request('POST', '/workspaces', { user: editor, body: { name } })).json.id as string;
  published = await create('Panduan Publik');
  const draft = await create('Draf Internal');
  for (const ws of [published, draft]) {
    const res = await h.request('PUT', `/workspaces/${ws}/files/docs/panduan.md`, {
      user: editor,
      body: { content: '# Panduan\n', baseSha: null },
    });
    expect(res.status).toBe(200);
  }
  // Hanya workspace ini yang "terbit" (sites/<id>/index.html ada).
  const site = path.join(h.env.DATA_DIR, 'sites', published);
  await mkdir(site, { recursive: true });
  await writeFile(path.join(site, 'index.html'), '<title>situs</title>');
});

afterAll(async () => {
  await h?.cleanup();
});

describe('GET /public/overview', () => {
  it('tanpa login: hanya workspace terbit, tanpa data penulis', async () => {
    const res = await h.request('GET', '/public/overview?days=7');
    expect(res.status).toBe(200);
    expect(res.json.days).toBe(7);
    expect(res.json.daily).toHaveLength(7);
    expect(res.json.workspaces.map((w: { name: string }) => w.name)).toEqual(['Panduan Publik']);
    expect(res.json.totals).toMatchObject({ workspaces: 1, views: 0 });
    const body = JSON.stringify(res.json);
    expect(body).not.toContain('Penulis Rahasia');
    expect(body).not.toContain('Draf Internal');
    expect(body).not.toContain('@');
  });

  it('default 30 hari, rentang tidak dikenal ditolak, respons diberi rate limit', async () => {
    const res = await h.request('GET', '/public/overview');
    expect(res.status).toBe(200);
    expect(res.json.days).toBe(30);
    expect(res.headers.get('ratelimit-limit')).toBe('120');
    expect((await h.request('GET', '/public/overview?days=999')).status).toBe(400);
  });

  it('terdaftar di OpenAPI', async () => {
    const res = await h.request('GET', '/openapi.json');
    expect(res.json.paths['/public/overview']).toBeDefined();
  });
});

describe('landingUrl (tautan "← Beranda" di situs)', () => {
  it('override BUILD_PORTAL_URL, lalu landing studio, lalu mati', () => {
    expect(landingUrl('/', 'http://localhost:3002')).toBe('/');
    expect(landingUrl('', 'http://localhost:3002/')).toBe('http://localhost:3002/welcome');
    expect(landingUrl(undefined, '')).toBe('');
  });
});
