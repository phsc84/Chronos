import { defineConfig } from '@playwright/test';

/** GUI tests against the built dist/chronos.html (§16.1). */
export default defineConfig({
  testDir: 'tests/gui',
  testMatch: '**/*.spec.ts',
  workers: 4,
  fullyParallel: true,
  reporter: 'list',
  use: {
    channel: process.env.CHRONOS_GUI_CHANNEL ?? 'msedge',
    viewport: { width: 1500, height: 1000 },
    locale: 'en-GB',
    timezoneId: 'Europe/Zurich',
    acceptDownloads: true,
  },
});
