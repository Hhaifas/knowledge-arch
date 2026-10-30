import { expect, test } from '@playwright/test';
import { PAGE_COMPILE_TIMEOUT, login, openFile, readFileFromApi, save } from './support/studio';

test('visual: buka tanpa edit tidak menyimpan; edit satu paragraf hanya mengubah paragraf itu', async ({
  page,
  request,
}) => {
  // Dokumen dengan gaya yang akan dinormalisasi editor visual (setext, __tebal__, hard break).
  const path = 'docs/menulis/format-teks.md';
  const original = await readFileFromApi(request, path);

  await login(page);
  await openFile(page, path);
  await page.getByRole('button', { name: 'Visual' }).click();
  const visual = page.getByTestId('visual-editor');
  // Editor visual dimuat malas (chunk MDXEditor dikompilasi saat pertama dibuka).
  await expect(visual.locator('[contenteditable="true"]')).toBeVisible({
    timeout: PAGE_COMPILE_TIMEOUT,
  });
  await expect(page.getByTestId('visual-fallback')).toHaveCount(0);

  // Membuka di visual tanpa edit tidak pernah membuat dokumen "berubah".
  await page.waitForTimeout(1_000);
  await expect(page.locator('[role=status][data-status]')).toHaveAttribute('data-status', 'clean');

  await visual.getByText('Teks setelah heading setext.').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Ditambah dari visual.');
  await expect(page.locator('[data-status="dirty"], [data-status="draft"]')).toBeVisible();

  // Mode diff memperlihatkan perubahan terhadap versi tersimpan.
  await page.getByRole('button', { name: 'Diff' }).click();
  await expect(page.getByTestId('diff-view')).toContainText('Ditambah dari visual.');
  await page.getByRole('button', { name: 'Visual' }).click();
  await expect(visual).toContainText('Ditambah dari visual.');

  // Fokus ada di tombol mode: Ctrl+S tetap menyimpan (pintasan tingkat editor file).
  await save(page);
  await expect(page.locator('[data-status="saved"]')).toBeVisible();

  const saved = await readFileFromApi(request, path);
  expect(saved).toBe(
    original.replace(
      'Teks setelah heading setext.',
      'Teks setelah heading setext. Ditambah dari visual.',
    ),
  );
});
