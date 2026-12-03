import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSitesApp, listSites, siteBuiltAt } from './static.ts';

const WS = '11111111-2222-4333-8444-555555555555';
let root: string;
let app: ReturnType<typeof createSitesApp>;

async function put(relative: string, content: string) {
  const file = path.join(root, ...relative.split('/'));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

const get = (url: string) => app.request(`http://sites.test${url}`);

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ka-sites-'));
  await put(`${WS}/index.html`, '<title>Docs &amp; &lt;Contoh&gt;</title><h1>beranda</h1>');
  await put(`${WS}/404.html`, '<h1>tidak ada</h1>');
  await put(`${WS}/fitur/tabs/index.html`, '<h1>tabs</h1>');
  await put(`${WS}/menulis.html`, '<h1>menulis</h1>');
  await put(`${WS}/assets/js/main.abc123.js`, 'console.log(1)');
  await put(`${WS}/img/logo.svg`, '<svg/>');
  // Di luar situs: tidak boleh pernah tersaji.
  await put('rahasia.txt', 'rahasia');
  await put(`other/index.html`, '<h1>lain</h1>');
  await put(`.work/${WS}/out/index.html`, '<h1>setengah jadi</h1>');
  await put(`${WS}.old/index.html`, '<h1>lama</h1>');
  app = createSitesApp(root);
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('createSitesApp', () => {
  it('menyajikan index, folder, file .html tanpa ekstensi, dan aset', async () => {
    const index = await get(`/sites/${WS}/`);
    expect(index.status).toBe(200);
    expect(index.headers.get('content-type')).toMatch(/text\/html/);
    expect(await index.text()).toContain('beranda');

    expect(await (await get(`/sites/${WS}/fitur/tabs/`)).text()).toContain('tabs');
    expect(await (await get(`/sites/${WS}/fitur/tabs`)).text()).toContain('tabs');
    expect(await (await get(`/sites/${WS}/menulis`)).text()).toContain('menulis');

    const asset = await get(`/sites/${WS}/assets/js/main.abc123.js`);
    expect(asset.headers.get('content-type')).toMatch(/javascript/);
    expect(asset.headers.get('cache-control')).toMatch(/immutable/);
    expect(index.headers.get('cache-control')).toBe('no-cache');
    expect(asset.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('mengalihkan /sites/<id> ke /sites/<id>/', async () => {
    const res = await get(`/sites/${WS}`);
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe(`/sites/${WS}/`);
  });

  it('memakai 404.html situs untuk halaman yang tidak ada', async () => {
    const res = await get(`/sites/${WS}/tidak-ada`);
    expect(res.status).toBe(404);
    expect(await res.text()).toContain('tidak ada');
  });

  it.each([
    `/sites/${WS}/%2e%2e/rahasia.txt`,
    `/sites/${WS}/%2E%2E%2Frahasia.txt`,
    `/sites/${WS}/..%2Frahasia.txt`,
    `/sites/${WS}/..%5Crahasia.txt`,
    `/sites/${WS}/fitur/%2e%2e/%2e%2e/rahasia.txt`,
    `/sites/${WS}/%00index.html`,
  ])('menolak path traversal %s', async (url) => {
    const res = await get(url);
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('rahasia');
  });

  it('URL yang sudah dinormalisasi tetap tidak bisa keluar dari folder situs', async () => {
    // `new URL` meresolusi `..` mentah sebelum sampai ke route: hasilnya path di luar /sites/<id>/.
    const res = await get(`/sites/${WS}/../../rahasia.txt`);
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('rahasia');
  });

  it('menolak ID tidak valid dan folder kerja antrean', async () => {
    for (const url of ['/sites/.work/', `/sites/${WS}.old/`, '/sites/a%2Fb/']) {
      expect((await get(url)).status).toBe(404);
    }
    expect((await get(`/sites/.work/${WS}/out/index.html`)).status).toBe(404);
    // `%2e%2e` dinormalisasi parser URL menjadi `/`: hasilnya indeks, bukan file di luar situs.
    const dotdot = await get('/sites/%2e%2e/');
    expect(await dotdot.text()).toContain('Situs knowledge-arch');
  });

  it('indeks di / dan /sites/ mendaftar situs yang sudah dibangun saja', async () => {
    for (const url of ['/', '/sites', '/sites/']) {
      const res = await get(url);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain(`href="/sites/${WS}/"`);
      // Judul situs di-escape; folder tanpa index.html / folder kerja tidak tampil.
      expect(html).toContain('Docs &#38; &#60;Contoh&#62;');
      expect(html).not.toContain('.work');
      expect(html).not.toContain('.old');
    }
  });

  it('indeks kosong dan situs belum dibangun menjelaskan cara Publish', async () => {
    const empty = createSitesApp(path.join(root, 'tidak-ada'));
    const res = await empty.request('http://sites.test/');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Belum ada situs');
    const missing = await get('/sites/belum-ada/');
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-type')).toMatch(/text\/html/);
    expect(await missing.text()).toContain('Publish');
  });

  it('404 untuk workspace tanpa build dan percent-encoding rusak = 400', async () => {
    expect((await get('/sites/belum-ada/')).status).toBe(404);
    expect((await get(`/sites/${WS}/%E0%A4%A`)).status).toBe(400);
  });

  it.skipIf(process.platform === 'win32')('tidak mengikuti symlink keluar dari situs', async () => {
    await symlink(path.join(root, 'rahasia.txt'), path.join(root, WS, 'bocor.txt'));
    const res = await get(`/sites/${WS}/bocor.txt`);
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('rahasia');
  });
});

describe('siteBuiltAt', () => {
  it('waktu build bila index.html ada, null bila belum atau ID tidak valid', async () => {
    expect(await siteBuiltAt(root, WS)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(await siteBuiltAt(root, 'belum-ada')).toBeNull();
    expect(await siteBuiltAt(root, '.work')).toBeNull();
    expect(await siteBuiltAt(root, '../other')).toBeNull();
  });
});

describe('listSites', () => {
  it('hanya situs dengan index.html, judul dari <title>', async () => {
    const sites = await listSites(root);
    expect(sites.map((site) => site.id).sort()).toEqual([WS, 'other'].sort());
    expect(sites.find((site) => site.id === WS)?.title).toBe('Docs & <Contoh>');
    expect(sites.find((site) => site.id === 'other')?.title).toBe('other');
  });
});

describe('penerima kunjungan di listener situs', () => {
  it('meneruskan POST /__ka/hit ke aplikasi hits, satu origin dengan situs', async () => {
    const seen: string[] = [];
    const hits = new Hono().post('/__ka/hit', (c) => {
      seen.push(c.req.header('origin') ?? '');
      return c.body(null, 204);
    });
    const withHits = createSitesApp(root, { hits });
    const res = await withHits.request('http://sites.test/__ka/hit', {
      method: 'POST',
      headers: { Origin: 'http://sites.test' },
      body: '{}',
    });
    expect(res.status).toBe(204);
    expect(seen).toEqual(['http://sites.test']);
    // Tanpa opsi hits, endpoint tidak ada.
    expect((await app.request('http://sites.test/__ka/hit', { method: 'POST' })).status).toBe(404);
  });
});

describe('framing situs', () => {
  it('tanpa studio: hanya origin sendiri (X-Frame-Options)', async () => {
    const res = await get(`/sites/${WS}/`);
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(res.headers.get('content-security-policy')).toBeNull();
  });

  it('dengan studio: frame-ancestors memuat origin studio saja', async () => {
    const framed = createSitesApp(root, { frameAncestors: ['http://localhost:3002/path'] });
    const res = await framed.request(`http://sites.test/sites/${WS}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toBe(
      "frame-ancestors 'self' http://localhost:3002",
    );
    expect(res.headers.get('x-frame-options')).toBeNull();
  });
});

describe('portal di listener situs', () => {
  it('portal menggantikan indeks dan CSP lengkapnya tidak ditimpa', async () => {
    const portal = new Hono().get('/', (c) =>
      c.html('<h1>portal</h1>', 200, { 'Content-Security-Policy': "default-src 'none'" }),
    );
    const withPortal = createSitesApp(root, { portal, frameAncestors: ['http://localhost:3002'] });
    const home = await withPortal.request('http://sites.test/');
    expect(await home.text()).toBe('<h1>portal</h1>');
    expect(home.headers.get('content-security-policy')).toBe("default-src 'none'");
    // Situs tetap memakai frame-ancestors listener.
    const site = await withPortal.request(`http://sites.test/sites/${WS}/`);
    expect(site.headers.get('content-security-policy')).toBe(
      "frame-ancestors 'self' http://localhost:3002",
    );
  });
});

describe('font untuk pratinjau portal', () => {
  it('font boleh dibaca lintas origin, file lain tidak', async () => {
    await put(`${WS}/assets/fonts/katex.woff2`, 'font');
    const font = await get(`/sites/${WS}/assets/fonts/katex.woff2`);
    expect(font.headers.get('access-control-allow-origin')).toBe('*');
    const js = await get(`/sites/${WS}/assets/js/main.abc123.js`);
    expect(js.headers.get('access-control-allow-origin')).toBeNull();
  });
});
