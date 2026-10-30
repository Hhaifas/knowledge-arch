import { expect, type Page } from '@playwright/test';
import { E2E_USER, E2E_WORKSPACE_ID } from './env';

export async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(E2E_USER.email);
  await page.getByLabel('Kata sandi').fill(E2E_USER.password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page.getByRole('heading', { name: 'Workspace' })).toBeVisible();
}

export async function openFile(page: Page, path: string) {
  await page.goto(`/w/${E2E_WORKSPACE_ID}?path=${encodeURIComponent(path)}`);
  await expect(page.locator('.cm-content')).toBeVisible();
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
