import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [
    ["list"],
    [
      "html",
      {
        outputFolder: "Smart-Cafe-Test-Reports/Frontend/playwright-report",
        open: "never",
      },
    ],
    [
      "json",
      {
        outputFile: "Smart-Cafe-Test-Reports/Evidence/playwright-results.json",
      },
    ],
  ],
  outputDir: "Smart-Cafe-Test-Reports/Evidence/test-artifacts",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "npx vite --host 127.0.0.1 --port 4173 --strictPort",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 90_000,
    env: {
      VITE_USE_FIREBASE_EMULATOR: "true",
      VITE_FIREBASE_API_KEY: "demo-api-key",
      VITE_FIREBASE_AUTH_DOMAIN: "demo-smart-cafe.firebaseapp.com",
      VITE_FIREBASE_PROJECT_ID: "demo-smart-cafe",
      VITE_FIREBASE_STORAGE_BUCKET: "demo-smart-cafe.appspot.com",
      VITE_FIREBASE_MESSAGING_SENDER_ID: "1234567890",
      VITE_FIREBASE_APP_ID: "1:1234567890:web:demo",
    },
  },
});
