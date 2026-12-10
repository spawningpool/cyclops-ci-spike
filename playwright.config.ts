import { defineConfig } from '@playwright/test';

const port = process.env.PORT ?? '3000';

/**
 * Smoke tests for the running app: start it first (`pnpm dev`, or `pnpm build && pnpm start`).
 * Set PLAYWRIGHT_CHANNEL=chrome to use an installed Chrome instead of the bundled Chromium.
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.APP_URL ?? `http://localhost:${port}`,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    trace: 'retain-on-failure',
  },
});
