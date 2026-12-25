import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end journeys against the dev server and the demo clients
 * (run `npm run db:local` and `npm run setup:dev` first). Invented data only;
 * no real WhatsApp, payment or insurance service is ever called.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  use: { trace: "retain-on-failure", actionTimeout: 15_000, navigationTimeout: 45_000 },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
  ],
  webServer: { command: "npm run dev", url: "http://localhost:3000/api/health", reuseExistingServer: true, timeout: 180_000 },
});
