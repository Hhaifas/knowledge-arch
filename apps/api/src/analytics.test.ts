import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pageView } from './db/schema.ts';
import { createHarness, type Harness } from './test/harness.ts';

let h: Harness;
let wsId: string;

beforeAll(async () => {
  h = await createHarness();
  const editor = await h.signUp('Editor');
  const res = await h.request('POST', '/workspaces', { user: editor, body: { name: 'Analitik' } });
  wsId = res.json.id;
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
