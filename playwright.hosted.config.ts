import { defineConfig } from "@playwright/test";

const port = 4200;
const basePath = "/hpos/";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/hosted-audit.spec.ts",
  fullyParallel: false,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${port}${basePath}`,
    trace: "retain-on-failure",
  },
  webServer: {
    command:
      `VITE_APP_MODE=hosted VITE_BASE_PATH=${basePath} pnpm --filter @hpos/web build && ` +
      `VITE_APP_MODE=hosted VITE_BASE_PATH=${basePath} pnpm --filter @hpos/web exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}${basePath}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
