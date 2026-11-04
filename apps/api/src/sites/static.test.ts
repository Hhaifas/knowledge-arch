import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSitesApp, siteBuiltAt } from './static.ts';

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
  await put(`${WS}/index.html`, '<h1>beranda</h1>');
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
    for (const url of ['/sites/.work/', `/sites/${WS}.old/`, '/sites/%2e%2e/', '/sites/a%2Fb/']) {
      expect((await get(url)).status).toBe(404);
    }
    expect((await get(`/sites/.work/${WS}/out/index.html`)).status).toBe(404);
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
