import { describe, expect, it } from 'vitest';
import { VisitorHasher, hitRoutes, isBot, referrerHost, type PageHit } from './collector.ts';

const SITE = '0b3e4c8a-1f2d-4e5f-8a9b-0c1d2e3f4a5b';
const UA = 'Mozilla/5.0 (Windows NT 10.0) Firefox/140.0';

function setup(now = () => Date.parse('2026-12-02T10:00:00Z')) {
  const hits: PageHit[] = [];
  const app = hitRoutes({
    record: (hit) => {
      hits.push(hit);
      return Promise.resolve();
    },
    allowedOrigins: ['http://localhost:3001'],
    trustProxy: false,
    now,
  });
  const send = (body: unknown, headers: Record<string, string> = {}) =>
    app.request('http://localhost:3003/__ka/hit', {
      method: 'POST',
      headers: { Origin: 'http://localhost:3003', 'User-Agent': UA, ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { hits, send };
}

describe('hitRoutes', () => {
  it('mencatat kunjungan dari origin situs sendiri dan dev reader', async () => {
    const { hits, send } = setup();
    const res = await send({
      site: SITE,
      path: '/panduan',
      source: 'docs/panduan.md',
      referrer: 'https://www.google.com/search?q=x',
    });
    expect(res.status).toBe(204);
    await send({ site: SITE, path: '/lain' }, { Origin: 'http://localhost:3001' });
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({
      workspaceId: SITE,
      path: '/panduan',
      source: 'docs/panduan.md',
      referrerHost: 'www.google.com',
    });
    expect(hits[0]?.visitor).toMatch(/^[0-9a-f]{32}$/);
    // Pengunjung yang sama di hari yang sama → hash sama.
    expect(hits[1]?.visitor).toBe(hits[0]?.visitor);
  });

  it('mengabaikan diam-diam (204) origin asing, bot, dan payload tidak valid', async () => {
    const { hits, send } = setup();
    const ok = { site: SITE, path: '/a' };
    const responses = await Promise.all([
      send(ok, { Origin: 'https://evil.example' }),
      send(ok, { Origin: '' }),
      send(ok, { 'User-Agent': 'Googlebot/2.1' }),
      send('{bukan json'),
      send({ site: 'bukan-uuid', path: '/a' }),
      send({ site: SITE, path: 'tanpa-garis-miring' }),
      send({ site: SITE, path: '/a', source: '../../etc/passwd' }),
      send({ site: SITE, path: `/${'x'.repeat(3000)}` }),
    ]);
    expect(responses.map((r) => r.status)).toEqual(Array(8).fill(204));
    expect(hits).toHaveLength(0);
  });

  it('rate limit per IP', async () => {
    const { send } = setup();
    let last = 0;
    for (let i = 0; i < 121; i++) last = (await send({ site: SITE, path: '/a' })).status;
    expect(last).toBe(429);
  });

  it('kegagalan simpan tidak membocorkan error', async () => {
    const app = hitRoutes({
      record: () => Promise.reject(new Error('db mati')),
      allowedOrigins: [],
      trustProxy: false,
    });
    const res = await app.request('http://localhost:3003/__ka/hit', {
      method: 'POST',
      headers: { Origin: 'http://localhost:3003', 'User-Agent': UA },
      body: JSON.stringify({ site: SITE, path: '/a' }),
    });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
  });
});

describe('helper', () => {
  it('hash berganti setiap hari dan tidak memuat IP', () => {
    let t = Date.parse('2026-12-02T23:59:00Z');
    const hasher = new VisitorHasher(() => t);
    const a = hasher.hash('203.0.113.7', UA);
    expect(hasher.hash('203.0.113.7', UA)).toBe(a);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toContain('203.0.113.7');
    t = Date.parse('2026-12-03T00:01:00Z');
    expect(hasher.hash('203.0.113.7', UA)).not.toBe(a);
  });

  it('bot dan referrer', () => {
    expect(isBot(undefined)).toBe(true);
    expect(isBot('Mozilla/5.0 (compatible; bingbot/2.0)')).toBe(true);
    expect(isBot(UA)).toBe(false);
    expect(referrerHost('http://localhost:3003/sites/x/', 'http://localhost:3003')).toBeNull();
    expect(referrerHost('javascript:alert(1)', 'http://localhost:3003')).toBeNull();
    expect(referrerHost('https://github.com/a', 'http://localhost:3003')).toBe('github.com');
  });
});
