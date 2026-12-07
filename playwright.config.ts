import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests. They run against the full stack started with `docker compose up`.
 * Override the address with E2E_BASE_URL.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    // Testing a server on a non-public certificate (e.g. https://localhost in production mode)
    ignoreHTTPSErrors: process.env.E2E_BASE_URL?.startsWith("https://localhost") ?? false,
    permissions: ["camera", "microphone"],
    launchOptions: {
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        "--auto-select-desktop-capture-source=Entire screen",
        "--autoplay-policy=no-user-gesture-required",
      ],
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
