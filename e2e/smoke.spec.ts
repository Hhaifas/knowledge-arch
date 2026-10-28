import { expect, test } from '@playwright/test';

test('API /health merespons ok', async ({ request }) => {
  const res = await request.get('http://localhost:4000/health');
  expect(res.ok()).toBe(true);
  expect(await res.json()).toMatchObject({ status: 'ok' });
});

test('studio meneruskan /api/* ke API (same-origin)', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.ok()).toBe(true);
  expect(await res.json()).toMatchObject({ status: 'ok' });
});

test('halaman studio tampil', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('knowledge-arch Studio');
});
