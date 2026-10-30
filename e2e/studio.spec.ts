import { expect, test } from '@playwright/test';
import { API_URL, E2E_USER, E2E_WORKSPACE_ID, READER_URL } from './support/env';
import {
  PAGE_COMPILE_TIMEOUT,
  appendText,
  editorText,
  login,
  openFile,
  save,
} from './support/studio';

test('(1) buat file → edit di source → simpan → tampil di reader', async ({ page }) => {
  const marker = `Halo dari e2e ${Date.now()}`;
  const fileName = `e2e-${Date.now()}`;

  await login(page);
  await page.getByRole('link', { name: /Contoh/ }).click();
  // Kunjungan pertama ke halaman workspace memicu kompilasi dev server (bisa > 15 detik).
  await expect(page.getByRole('tree')).toBeVisible({ timeout: PAGE_COMPILE_TIMEOUT });

  // Buat file baru lewat context menu folder docs.
  await page.locator('[data-path="docs"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'File baru' }).click();
  await page.getByLabel('Nama').fill(fileName);
  await page.getByRole('button', { name: 'Buat' }).click();

  // File baru langsung terbuka dengan template (judul dari nama file).
  await expect(page).toHaveURL(new RegExp(`path=docs%2F${fileName}\\.md`));
  await expect(page.locator('.cm-content')).toContainText('title:');
  await expect(page.locator('[data-path="docs/' + fileName + '.md"]')).toBeVisible();

  await appendText(page, `## ${marker}\n\nParagraf yang ditulis di editor source.\n`);
  await expect(page.locator('[data-status="dirty"], [data-status="draft"]')).toBeVisible();
  // Preview (iframe origin terpisah) ikut menampilkan perubahan.
  await expect(page.frameLocator('iframe[title="Preview"]').getByText(marker)).toBeVisible();

  await save(page);
  await expect(page.locator('[data-status="saved"]')).toBeVisible();

  // Reader dev membaca worktree workspace: halaman baru muncul (HMR / route baru).
  const readerPage = await page.context().newPage();
  await expect(async () => {
    await readerPage.goto(`${READER_URL}/${fileName}`);
    await expect(readerPage.getByRole('heading', { name: marker })).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 90_000, intervals: [2_000] });
  await expect(readerPage.getByText('Paragraf yang ditulis di editor source.')).toBeVisible();
});

test('(2) konflik edit: penyimpan kedua ditanya, tidak ada yang tertimpa diam-diam', async ({
  browser,
  request,
}) => {
  const path = 'docs/menulis/daftar.md';
  const alice = await browser.newPage();
  const bob = await browser.newPage();
  await login(alice);
  await login(bob);
  await openFile(alice, path);
  await openFile(bob, path);

  // Alice menyimpan lebih dulu.
  await appendText(alice, '\nTambahan dari Alice.\n');
  await save(alice);
  await expect(alice.locator('[data-status="saved"]')).toBeVisible();

  // Bob masih memegang versi lama → 409 → dialog konflik.
  await appendText(bob, '\nTambahan dari Bob.\n');
  await save(bob);
  await expect(bob.getByRole('dialog', { name: 'File sudah berubah' })).toBeVisible();
  await expect(bob.locator('[data-status="conflict"]')).toBeVisible();

  // Isi di server masih versi Alice (Bob tidak menimpa).
  const signIn = await request.post(`${API_URL}/auth/sign-in/email`, {
    data: E2E_USER,
    headers: { Origin: 'http://localhost:3002' },
  });
  expect(signIn.ok()).toBe(true);
  const file = await (
    await request.get(`${API_URL}/workspaces/${E2E_WORKSPACE_ID}/files/${path}`)
  ).json();
  expect(file.content).toContain('Tambahan dari Alice.');
  expect(file.content).not.toContain('Tambahan dari Bob.');

  // Bob memilih memuat versi server: editornya kini berisi tulisan Alice.
  await bob.getByRole('button', { name: 'Muat versi server (buang perubahan saya)' }).click();
  await expect(bob.getByRole('dialog')).toBeHidden();
  await expect(bob.locator('[data-status="clean"]')).toBeVisible();
  expect(await editorText(bob)).toContain('Tambahan dari Alice.');
  expect(await editorText(bob)).not.toContain('Tambahan dari Bob.');
});
