import { expect, test } from '@playwright/test';
import { API_URL } from './support/env';

test('API /health merespons ok', async ({ request }) => {
  const res = await request.get(`${API_URL}/health`);
  expect(res.ok()).toBe(true);
  expect(await res.json()).toMatchObject({ status: 'ok' });
});

test('studio meneruskan /api/* ke API (same-origin)', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.ok()).toBe(true);
  expect(await res.json()).toMatchObject({ status: 'ok' });
});

test('tanpa sesi: landing publik, lalu login', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Masuk ke Studio');
});

test('tanpa sesi, halaman studio mengarahkan ke login dengan tujuan kembali', async ({ page }) => {
  await page.goto('/w/contoh');
  await expect(page).toHaveURL(/\/login\?next=%2Fw%2Fcontoh$/);
});
