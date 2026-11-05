import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E_WORKSPACE_ID } from './support/env';
import { PAGE_COMPILE_TIMEOUT, login, openFile } from './support/studio';

/** Audit WCAG 2.1 A/AA otomatis (axe-core). Preview MDX (iframe origin lain) diaudit terpisah. */
async function audit(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .exclude('iframe')
    .analyze();
  const summary = result.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
  }));
  expect(summary).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`aksesibilitas (${scheme})`, () => {
    test.use({ colorScheme: scheme });

    test('landing dan login', async ({ page }) => {
      await page.goto('/welcome');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({
        timeout: PAGE_COMPILE_TIMEOUT,
      });
      await audit(page);
      await page.goto('/login');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await audit(page);
    });

    test('dashboard, editor, dan pengaturan', async ({ page }) => {
      await login(page);
      await audit(page);
      await openFile(page, 'docs/intro.md');
      await audit(page);
      await page.goto(`/w/${E2E_WORKSPACE_ID}/settings`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({
        timeout: PAGE_COMPILE_TIMEOUT,
      });
      await audit(page);
    });
  });
}

test('keyboard: skip link membawa fokus ke konten utama', async ({ page }) => {
  await login(page);
  // Muat ulang: setelah navigasi klien dari login, Chrome melanjutkan Tab dari posisi tombol
  // Masuk, bukan dari awal halaman. Skip link diuji untuk kunjungan halaman penuh.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Workspace' })).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Lompat ke konten utama' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
});

test('keyboard: command palette dan dialog bisa dipakai tanpa mouse', async ({ page }) => {
  await login(page);
  await openFile(page, 'docs/intro.md');
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('combobox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('landing ↔ login: Mulai menulis membuka form masuk, daftar tanpa nama, bisa kembali', async ({
  page,
}) => {
  await page.goto('/welcome');
  // Masuk sebagai default: akun yang sudah ada tidak memanggil endpoint daftar (422).
  await page.getByRole('link', { name: 'Mulai menulis' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('button', { name: 'Masuk', exact: true })).toBeVisible({
    timeout: PAGE_COMPILE_TIMEOUT,
  });
  await page.getByRole('link', { name: 'Kembali ke beranda' }).click();
  await expect(page).toHaveURL(/\/welcome$/);

  await page.getByRole('link', { name: 'Masuk' }).click();
  await page.getByRole('button', { name: 'Belum punya akun? Daftar' }).click();
  await expect(page).toHaveURL(/mode=signup/);
  await expect(page.getByRole('heading', { level: 1, name: 'Buat akun' })).toBeVisible();
  // Daftar cukup email + kata sandi; nama diambil dari email.
  await expect(page.getByLabel('Nama')).toHaveCount(0);
  // Ganti mode memakai replace: Back browser kembali ke landing, bukan ke mode sebelumnya.
  await page.goBack();
  await expect(page).toHaveURL(/\/welcome$/);
});
