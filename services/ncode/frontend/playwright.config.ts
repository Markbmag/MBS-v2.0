import { defineConfig } from '@playwright/test';

// Run against an already running MBS instance with its own test schema.
export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: process.env.MBS_TEST_URL || 'http://127.0.0.1:30000',
    launchOptions: { executablePath: process.env.NCODE_E2E_CHROMIUM || undefined },
  },
});
