import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { E2E_DATA_DIR, E2E_WORKSPACE_ID, SITES_URL, STUDIO_URL } from './support/env';
import { PAGE_COMPILE_TIMEOUT, login } from './support/studio';

/**
 * Landing studio sebagai pintu masuk dokumentasi (D-065). Build Docusaurus sungguhan terlalu lama
 * untuk e2e, jadi situs workspace seed dipalsukan dengan satu index.html: statistik publik hanya
 * butuh tanda "sudah dibangun".
 */
const siteDir = path.join(E2E_DATA_DIR, 'sites', E2E_WORKSPACE_ID);

test.describe('landing dan dokumentasi terbit', () => {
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

  test('section kedua menampilkan situs terbit dan statistik tanpa login', async ({ page }) => {
    await page.goto('/welcome');
    const overview = page.locator('#dokumentasi');
    await expect(overview.getByRole('heading', { name: 'Dokumentasi terbit' })).toBeVisible({
      timeout: PAGE_COMPILE_TIMEOUT,
    });
    // Tepat setelah hero (section pertama).
    await expect(page.locator('main > section').nth(1)).toHaveId('dokumentasi');
    await expect(overview.getByText('Workspace terbit')).toBeVisible();
    const card = overview.getByRole('listitem').filter({ hasText: 'Contoh' });
    await card.getByRole('link', { name: 'Buka dokumentasi' }).click();
    await expect(page).toHaveURL(new RegExp(`:3003/sites/${E2E_WORKSPACE_ID}/$`));
    await expect(page.getByRole('heading', { name: 'Situs e2e' })).toBeVisible();
  });

  test('satu situs terbit: "Baca dokumentasi" langsung membuka situs Docusaurus', async ({
    page,
  }) => {
    await page.goto('/welcome');
    const button = page.getByRole('link', { name: 'Baca dokumentasi' });
    await expect(button).toHaveAttribute('href', new RegExp(`/sites/${E2E_WORKSPACE_ID}/$`), {
      timeout: PAGE_COMPILE_TIMEOUT,
    });
    await button.click();
    await expect(page.getByRole('heading', { name: 'Situs e2e' })).toBeVisible();
  });

  test(':3003/ dialihkan ke landing studio', async ({ request }) => {
    const res = await request.get(`${SITES_URL}/`, { maxRedirects: 0 });
    expect(res.status()).toBe(302);
    expect(res.headers().location).toBe(`${STUDIO_URL}/welcome`);
  });

  test('tombol Beranda di studio kembali ke landing saat sudah login', async ({ page }) => {
    await login(page);
    await page.getByTestId('back-to-landing').click();
    await expect(page).toHaveURL(/\/welcome$/);
    // Sudah login: tombol masuk berganti menjadi "Buka Studio".
    await expect(
      page.getByRole('navigation').getByRole('link', { name: 'Buka Studio' }),
    ).toBeVisible();
  });
});
