import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests (npm run test:e2e): the cloud edition served by the
 * Hosting emulator, with Auth, Firestore, Storage and Functions emulators.
 * Functional scenarios run on a desktop browser; the responsive scenario
 * then replays the main screens on a phone, a tablet and a desktop.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  outputDir: 'test-results/playwright',
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }], ['json', { outputFile: 'test-results/e2e-results.json' }]],
  globalSetup: './tests/e2e/global-setup.ts',
  // Local edition (GitHub Pages build), to export a backup and migrate it to the cloud.
  webServer: {
    command: 'npx vite preview --outDir test-results/local-dist --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 60_000,
  },
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5050',
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    actionTimeout: 20_000,
    navigationTimeout: 30_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
  },
  projects: [
    { name: 'fonctionnel', testIgnore: /responsive\.spec/, use: { viewport: { width: 1440, height: 900 } } },
    { name: 'ordinateur', testMatch: /responsive\.spec/, dependencies: ['fonctionnel'], use: { viewport: { width: 1440, height: 900 } } },
    {
      name: 'tablette',
      testMatch: /responsive\.spec/,
      dependencies: ['fonctionnel'],
      use: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    },
    { name: 'telephone', testMatch: /responsive\.spec/, dependencies: ['fonctionnel'], use: { ...devices['Pixel 7'] } },
  ],
})
