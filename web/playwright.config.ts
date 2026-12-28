import { defineConfig } from '@playwright/test';

/** Runs the web app against the API's preview mode, so it needs no accounts and sends no email. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  use: { baseURL: 'http://localhost:3000', trace: 'retain-on-failure' },
  webServer: [
    { command: 'npm run preview', cwd: '../api', url: 'http://localhost:4000', reuseExistingServer: true },
    { command: 'npm run preview', url: 'http://localhost:3000/login', reuseExistingServer: true, timeout: 120_000 },
  ],
});
