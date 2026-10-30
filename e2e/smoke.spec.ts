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

test('tanpa sesi, studio mengarahkan ke halaman login', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Masuk ke Studio');
});
