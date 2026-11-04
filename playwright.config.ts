import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import {
  API_HOST,
  API_PORT,
  API_URL,
  E2E_DATA_DIR,
  E2E_WORKSPACE_ID,
  E2E_WORKTREE,
  READER_URL,
  STUDIO_URL,
} from './e2e/support/env';

const isCI = Boolean(process.env.CI);
const quote = (value: string) => `"${value}"`;
const support = (file: string) => `node ${quote(path.join('e2e', 'support', file))}`;

/**
 * Env API e2e: semua path data di folder sementara e2e/.data (bukan data/ milik pengguna).
 * Variabel ini menang atas .env (`--env-file` dan Next tidak menimpa env yang sudah ada).
 */
const apiEnv = {
  API_HOST,
  API_PORT: String(API_PORT),
  BETTER_AUTH_URL: API_URL,
  DATA_DIR: E2E_DATA_DIR,
  DATABASE_URL: `pglite://${path.join(E2E_DATA_DIR, 'db')}`,
  SEED_WORKSPACE_ID: E2E_WORKSPACE_ID,
  // Gagal cepat: DB macet → API keluar dengan pesan jelas, bukan menunggu timeout webServer.
  DB_INIT_TIMEOUT_MS: '45000',
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  // Mesin dev bermemori terbatas: satu worker.
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: isCI ? 'github' : 'list',
  use: {
    baseURL: STUDIO_URL,
    // Studio memilih bahasa dari Accept-Language; test memakai teks Indonesia.
    locale: 'id-ID',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // Data e2e selalu bersih: reset → seed (ID workspace tetap) → API tanpa watch (D-052).
      command: [
        `${support('reset-data.mjs')} ${quote(E2E_DATA_DIR)}`,
        'pnpm --filter @knowledge-arch/api seed',
        'pnpm --filter @knowledge-arch/api start',
      ].join(' && '),
      url: `${API_URL}/health`,
      env: apiEnv,
      reuseExistingServer: false,
      // Log start-up API (tahap DB, "API listening on ...") tampil di output Playwright.
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: 120_000,
    },
    {
      command: 'pnpm --filter @knowledge-arch/studio dev',
      url: `${STUDIO_URL}/login`,
      // Studio harus memproksikan /api/* ke API e2e; server dev yang sudah jalan memakai .env.
      env: { API_ORIGIN: API_URL },
      reuseExistingServer: false,
      timeout: 240_000,
    },
    {
      // Reader dev menunjuk ke worktree workspace e2e (edit lewat studio → HMR reader).
      command: `${support('wait-for-path.mjs')} ${quote(path.join(E2E_WORKTREE, 'docs'))} && pnpm --filter @knowledge-arch/reader dev`,
      url: READER_URL,
      env: { WORKSPACE_PATH: E2E_WORKTREE },
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
});
