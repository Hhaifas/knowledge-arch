import { expect, test } from '@playwright/test';
import { E2E_WORKSPACE_ID, READER_URL } from './support/env';
import {
  PAGE_COMPILE_TIMEOUT,
  appendText,
  login,
  openFile,
  readFileFromApi,
  save,
  writeFileViaApi,
} from './support/studio';

test('(3) restore versi lama dari panel Riwayat', async ({ page, request }) => {
  const path = `docs/e2e-riwayat-${Date.now()}.md`;
  const v1 = '---\ntitle: Riwayat\n---\n\n# Riwayat\n\nVersi pertama yang benar.\n';
  const v2 = '---\ntitle: Riwayat\n---\n\n# Riwayat\n\nVersi kedua yang keliru.\n';
  const first = await writeFileViaApi(request, path, v1);
  await writeFileViaApi(request, path, v2);

  await login(page);
  await openFile(page, path);
  await expect(page.locator('.cm-content').first()).toContainText('Versi kedua yang keliru.');

  await page.getByRole('tab', { name: 'Riwayat' }).click();
  const older = page.locator(`[data-commit="${first.commit}"]`);
  await expect(older).toBeVisible();
  await older.click();

  // Diff berdampingan versi lama ↔ versi tersimpan saat ini.
  const version = page.getByTestId('version-view');
  await expect(version).toBeVisible();
  await expect(version.getByText('Versi pertama yang benar.')).toBeVisible();
  await expect(version.getByText('Versi kedua yang keliru.')).toBeVisible();

  await version.getByRole('button', { name: 'Pulihkan versi ini' }).click();
  const confirm = page.getByRole('dialog', { name: 'Pulihkan versi ini?' });
  await confirm.getByRole('button', { name: 'Pulihkan versi ini' }).click();

  // Editor kembali ke isi versi lama, status bersih (restore = commit baru di server).
  await expect(version).toBeHidden();
  await expect(page.locator('.cm-content').first()).toContainText('Versi pertama yang benar.');
  await expect(page.locator('[role=status][data-status]')).toHaveAttribute('data-status', 'clean');
  expect(await readFileFromApi(request, path)).toBe(v1);

  // Riwayat bertambah satu commit (riwayat lama tidak dihapus).
  await expect(page.locator('[data-commit]')).toHaveCount(3);
});

test('branch draf: edit → tinjau diff → publish → tampil di reader', async ({ page, request }) => {
  const stamp = Date.now();
  const path = `docs/e2e-publish-${stamp}.md`;
  const branch = `draf/e2e-${stamp}`;
  const marker = `Tambahan dari branch ${stamp}`;
  await writeFileViaApi(request, path, '---\ntitle: Publish\n---\n\n# Publish\n\nIsi awal.\n');

  await login(page);
  await openFile(page, path);

  // Buat branch draf dari menu branch.
  await page.getByTestId('branch-menu').click();
  await page.getByRole('menuitem', { name: 'Branch baru…' }).click();
  await page.getByLabel('Nama branch').fill(branch);
  await page.getByRole('button', { name: 'Buat branch' }).click();
  await expect(page).toHaveURL(new RegExp(`branch=${encodeURIComponent(branch)}`));
  await expect(page.getByTestId('branch-menu')).toContainText(branch);
  await expect(page.locator('[role=status][data-status]')).toHaveAttribute('data-status', 'clean', {
    timeout: PAGE_COMPILE_TIMEOUT,
  });

  await appendText(page, `\n${marker}\n`);
  await save(page);
  await expect(page.locator('[data-status="saved"]')).toBeVisible();
  // main belum berubah.
  expect(await readFileFromApi(request, path)).not.toContain(marker);

  // Tinjau perubahan lalu publish.
  await page.getByTestId('publish-open').click();
  const dialog = page.getByRole('dialog', { name: `Publish ${branch} ke main` });
  await expect(dialog.getByRole('list', { name: 'File yang berubah' })).toContainText(path);
  await expect(dialog.getByTestId('diff-view')).toContainText(marker);
  await dialog.getByTestId('publish-confirm').click();

  // Branch dihapus setelah publish → kembali ke main; isi main kini memuat perubahan.
  await expect(page).not.toHaveURL(/branch=/);
  await expect(page.getByTestId('branch-menu')).toContainText('main');
  expect(await readFileFromApi(request, path)).toContain(marker);

  const readerPage = await page.context().newPage();
  await expect(async () => {
    await readerPage.goto(`${READER_URL}/e2e-publish-${stamp}`);
    await expect(readerPage.getByText(marker)).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 90_000, intervals: [2_000] });
});

test('command palette membuka file dan frontmatter form menulis ke YAML', async ({ page }) => {
  await login(page);
  await page.goto(`/w/${E2E_WORKSPACE_ID}`);
  await expect(page.getByRole('tree')).toBeVisible({ timeout: PAGE_COMPILE_TIMEOUT });

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByPlaceholder('Cari file atau perintah…').fill('menulis/tabel');
  await palette.getByRole('option', { name: /docs\/menulis\/tabel/ }).click();
  await expect(page).toHaveURL(/path=docs%2Fmenulis%2Ftabel/);
  await expect(page.locator('.cm-content').first()).toBeVisible();

  await page.getByRole('tab', { name: 'Properti' }).click();
  const title = page.getByLabel(/^Judul/);
  await title.fill('Tabel dari form');
  await title.press('Enter');
  await expect(page.locator('.cm-content').first()).toContainText('title: Tabel dari form');
  await expect(page.locator('[data-status="dirty"], [data-status="draft"]')).toBeVisible();
});
