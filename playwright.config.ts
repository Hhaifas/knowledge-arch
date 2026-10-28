import { defineConfig, devices } from '@playwright/test';

const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  // Mesin dev bermemori terbatas: satu worker.
  workers: 1,
  reporter: isCI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:3002',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'pnpm --filter @knowledge-arch/api dev',
      url: 'http://localhost:4000/health',
      reuseExistingServer: !isCI,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @knowledge-arch/studio dev',
      url: 'http://localhost:3002',
      reuseExistingServer: !isCI,
      timeout: 180_000,
    },
  ],
});
