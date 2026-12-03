import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { E2E_DATA_DIR, E2E_WORKSPACE_ID, SITES_URL } from './support/env';

/**
 * Portal publik (D-062) di listener situs API. Build Docusaurus sungguhan terlalu lama untuk e2e,
 * jadi situs workspace seed dipalsukan dengan satu index.html: portal hanya butuh tanda "sudah
 * dibangun"; daftar dokumen dan pencarian berasal dari repo Git workspace.
 */
const siteDir = path.join(E2E_DATA_DIR, 'sites', E2E_WORKSPACE_ID);

test.describe('portal publik', () => {
  test.beforeAll(async () => {
    await mkdir(siteDir, { recursive: true });
    await writeFile(
      path.join(siteDir, 'index.html'),
      '<!doctype html><html lang="id"><head><title>Situs contoh</title></head><body><h1>Situs e2e</h1></body></html>',
    );
  });

  // Spec lain (panel Reader studio) mengharapkan situs belum dibangun.
  test.afterAll(async () => {
    await rm(siteDir, { recursive: true, force: true });
  });

  test('beranda menampilkan workspace terbit tanpa login dan tanpa skrip', async ({ page }) => {
    const res = await page.goto(`${SITES_URL}/`);
    expect(res?.headers()['content-security-policy']).toContain("default-src 'none'");
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Portal dokumentasi');
    const card = page.getByRole('article').filter({ hasText: 'Contoh' });
    await expect(card).toBeVisible();
    await expect(page.locator('script')).toHaveCount(0);
  });

  test('Pratinjau memuat situs di iframe tanpa pindah halaman', async ({ page }) => {
    await page.goto(`${SITES_URL}/`);
    const frame = page.frameLocator('iframe[name="ka-preview"]');
    await expect(frame.getByText('Klik Pratinjau')).toBeVisible();
    await page
      .getByRole('article')
      .filter({ hasText: 'Contoh' })
      .getByRole('link', { name: 'Pratinjau' })
      .click();
    await expect(frame.getByRole('heading', { name: 'Situs e2e' })).toBeVisible();
    await expect(page).toHaveURL(`${SITES_URL}/`);
  });

  test('detail workspace mendaftar dokumen, pencarian memberi hasil', async ({ page }) => {
    await page.goto(`${SITES_URL}/`);
    await page.getByRole('article').getByRole('link', { name: 'Contoh' }).click();
    await expect(page).toHaveURL(`${SITES_URL}/w/${E2E_WORKSPACE_ID}`);
    await expect(page.getByRole('heading', { name: 'Semua dokumen' })).toBeVisible();
    await expect(page.getByText('docs/intro.md')).toBeVisible();

    await page.getByRole('searchbox', { name: 'Cari dokumen' }).fill('Selamat datang');
    await page.getByRole('button', { name: 'Cari' }).click();
    await expect(page).toHaveURL(/\/cari\?q=Selamat\+datang$/);
    await expect(page.getByText(/\d+ hasil untuk/)).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'docs/intro.md' })).toBeVisible();
  });
});
