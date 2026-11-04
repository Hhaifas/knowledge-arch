import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { API_URL, E2E_USER, E2E_WORKSPACE_ID, STUDIO_URL } from './env';

/** Kompilasi on-demand dev server Next untuk halaman yang pertama kali dibuka. */
export const PAGE_COMPILE_TIMEOUT = 90_000;

export async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(E2E_USER.email);
  await page.getByLabel('Kata sandi').fill(E2E_USER.password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Workspace' })).toBeVisible();
}

export async function openFile(page: Page, path: string) {
  await page.goto(`/w/${E2E_WORKSPACE_ID}?path=${encodeURIComponent(path)}`);
  await expect(page.locator('.cm-content').first()).toBeVisible({ timeout: PAGE_COMPILE_TIMEOUT });
  await expect(page.locator('[role=status][data-status]')).toHaveAttribute('data-status', 'clean');
}

/** Ketik di akhir dokumen CodeMirror. */
export async function appendText(page: Page, text: string) {
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(text);
}

export async function save(page: Page) {
  await page.keyboard.press('Control+s');
}

export function editorText(page: Page) {
  return page.locator('.cm-content').innerText();
}

/** Baca isi file langsung dari API (sumber kebenaran: Git), bukan dari editor. */
export async function readFileFromApi(request: APIRequestContext, path: string): Promise<string> {
  const signIn = await request.post(`${API_URL}/auth/sign-in/email`, {
    data: E2E_USER,
    headers: { Origin: STUDIO_URL },
  });
  expect(signIn.ok()).toBe(true);
  const response = await request.get(`${API_URL}/workspaces/${E2E_WORKSPACE_ID}/files/${path}`);
  expect(response.ok()).toBe(true);
  const file = (await response.json()) as { content: string };
  return file.content;
}

/** Tulis file lewat API (menyiapkan riwayat tanpa UI). Mengembalikan commit dan SHA blob. */
export async function writeFileViaApi(
  request: APIRequestContext,
  path: string,
  content: string,
  branch = 'main',
): Promise<{ commit: string; sha: string }> {
  const signIn = await request.post(`${API_URL}/auth/sign-in/email`, {
    data: E2E_USER,
    headers: { Origin: STUDIO_URL },
  });
  expect(signIn.ok()).toBe(true);
  const base = `${API_URL}/workspaces/${E2E_WORKSPACE_ID}/files/${path}`;
  const current = await request.get(`${base}?ref=${encodeURIComponent(branch)}`);
  const baseSha = current.ok() ? ((await current.json()) as { sha: string }).sha : null;
  const response = await request.put(base, {
    data: { content, baseSha, branch },
    headers: { Origin: STUDIO_URL },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { commit: string; sha: string };
}
