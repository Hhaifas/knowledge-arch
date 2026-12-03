import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import type { PortalService } from '../portal/service.ts';
import { createHarness } from '../test/harness.ts';
import { portalRoutes } from './portal.ts';

const WS = '0b3e4c8a-1f2d-4e5f-8a9b-0c1d2e3f4a5b';
const EVIL = '<img src=x onerror=alert(1)>';

const workspace = {
  id: WS,
  name: `Panduan ${EVIL}`,
  documents: 2,
  updatedAt: '2026-12-01T10:00:00.000Z',
  builtAt: '2026-12-02T10:00:00.000Z',
};
const daily = [
  { day: '2026-12-01', views: 3 },
  { day: '2026-12-02', views: 5 },
];

// Hanya metode yang dipakai halaman; data palsu tanpa DB.
const service = {
  overview: (days: number) =>
    Promise.resolve({
      days,
      workspaces: [workspace],
      totals: { workspaces: 1, documents: 2, views: 8 },
      daily,
      topDocuments: [
        {
          workspaceId: WS,
          workspaceName: workspace.name,
          path: `/sites/${WS}/mulai`,
          source: 'docs/mulai.md',
          views: 5,
        },
        {
          workspaceId: WS,
          workspaceName: workspace.name,
          path: '//evil.example/x',
          source: null,
          views: 1,
        },
      ],
    }),
  workspaceDetail: (id: string, days: number) =>
    Promise.resolve(
      id === WS
        ? {
            workspace,
            days,
            documents: [
              {
                path: 'docs/a b/intro.md',
                title: `Intro ${EVIL}`,
                readerPath: '/a-b/intro',
                updatedAt: null,
              },
            ],
            totals: { views: 8 },
            daily,
            topDocuments: [],
          }
        : null,
    ),
  search: (q: string) =>
    Promise.resolve(
      q === 'pasang'
        ? [
            {
              workspaceId: WS,
              workspaceName: workspace.name,
              path: 'docs/mulai.md',
              title: 'Mulai',
              readerPath: '/mulai',
              snippet: `cara pasang ${EVIL}`,
              score: 1,
            },
          ]
        : [],
    ),
} as unknown as PortalService;

const app = portalRoutes({
  service,
  studioOrigin: 'http://localhost:3002',
  frameAncestors: ['http://localhost:3002'],
  trustProxy: false,
});
const get = async (path: string) => {
  const res = await app.request(`http://sites.test${path}`);
  return { res, body: await res.text() };
};

describe('portal publik', () => {
  it('beranda: CSP tanpa skrip, tanpa <script>, iframe pratinjau tanpa allow-same-origin', async () => {
    const { res, body } = await get('/');
    expect(res.status).toBe(200);
    const policy = res.headers.get('content-security-policy') ?? '';
    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toContain('script-src');
    expect(policy).toContain("frame-ancestors 'self' http://localhost:3002");
    expect(body).not.toMatch(/<script/i);
    expect(body).toMatch(
      /<iframe\s+name="ka-preview"[^>]*sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"/,
    );
    expect(body).not.toContain('allow-same-origin');
  });

  it('meng-escape data (nama workspace, judul, cuplikan, kata kunci)', async () => {
    for (const path of ['/', `/w/${WS}`, '/cari?q=pasang', `/cari?q=${encodeURIComponent(EVIL)}`]) {
      const { body } = await get(path);
      expect(body, path).not.toContain(EVIL);
      expect(body, path).not.toMatch(/<img/i);
    }
  });

  it('tautan baca, pratinjau, dan edit di studio', async () => {
    const { body } = await get(`/w/${WS}`);
    expect(body).toContain(`href="/sites/${WS}/a-b/intro" target="ka-preview"`);
    expect(body).toContain(`http://localhost:3002/w/${WS}?path=docs%2Fa+b%2Fintro.md`);
    expect(body).toContain(`http://localhost:3002/w/${WS}/analytics`);
  });

  it('path kunjungan //host tidak dijadikan tautan', async () => {
    const { body } = await get('/');
    expect(body).toContain(`href="/sites/${WS}/mulai"`);
    expect(body).not.toContain('href="//evil.example/x"');
  });

  it('workspace tidak terbit atau ID tidak valid → 404', async () => {
    expect((await get('/w/0b3e4c8a-1f2d-4e5f-8a9b-000000000000')).res.status).toBe(404);
    expect((await get('/w/bukan-uuid')).res.status).toBe(404);
  });

  it('parameter tidak valid jatuh ke default; indeks lama diarahkan ke portal', async () => {
    expect((await get('/?hari=999')).res.status).toBe(200);
    const res = await app.request('http://sites.test/sites');
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('/');
  });
});

describe('portal dipasang di app lain', () => {
  it('rate limit portal tidak ikut membatasi route induk (aset situs, API)', async () => {
    const parent = new Hono();
    parent.route('/', app);
    parent.get('/:site/assets/app.js', (c) => c.text('js'));
    const portal = await parent.request('http://sites.test/');
    expect(portal.headers.get('ratelimit-limit')).toBe('120');
    const asset = await parent.request(`http://sites.test/${WS}/assets/app.js`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('ratelimit-limit')).toBeNull();
  });

  it('tautan situs mengikuti template baseUrl (nginx Compose: /{id}/)', async () => {
    const nginx = portalRoutes({
      service,
      studioOrigin: '',
      frameAncestors: [],
      trustProxy: false,
      siteBaseUrl: '/{id}/',
    });
    const body = await (await nginx.request(`http://sites.test/w/${WS}`)).text();
    expect(body).toContain(`href="/${WS}/a-b/intro" target="ka-preview"`);
    expect(body).not.toContain('/sites/');
    // Tanpa origin studio: tombol edit disembunyikan.
    expect(body).not.toContain('Edit di Studio');
  });

  it('app API memasang portal hanya bila listener situs mati (SITES_PORT=0)', async () => {
    const off = await createHarness({ SITES_PORT: '0', BUILD_BASE_URL: '/{id}/' });
    const on = await createHarness();
    try {
      const res = await off.app.request('/');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
      expect(await res.text()).toContain('Portal dokumentasi');
      expect((await off.app.request('/cari?q=x')).status).toBe(200);
      // Route API tidak terkena rate limit portal.
      expect((await off.app.request('/health')).headers.get('ratelimit-limit')).toBeNull();
      expect((await on.app.request('/')).status).toBe(404);
    } finally {
      await off.cleanup();
      await on.cleanup();
    }
  });
});
