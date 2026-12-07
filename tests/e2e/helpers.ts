import { expect, type Browser, type Page } from "@playwright/test";

export function uniqueEmail() {
  return `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

/** Registers a new user through the UI and lands on the dashboard. */
export async function registerHost(page: Page, name = "מארחת בדיקה") {
  await page.goto("/register");
  await page.locator('input[name="name"]').fill(name);
  await page.locator('input[name="email"]').fill(uniqueEmail());
  await page.locator('input[name="password"]').fill("password123");
  await page.locator('input[name="acceptPrivacy"]').check();
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/dashboard/);
}

/** Creates a meeting from the dashboard and returns its id. */
export async function createMeeting(page: Page, opts: { title?: string; password?: string } = {}) {
  if (opts.title) await page.locator('input[name="title"]').fill(opts.title);
  if (opts.password) await page.locator('input[name="password"]').fill(opts.password);
  const res = page.waitForResponse((r) => r.url().endsWith("/api/meetings") && r.request().method() === "POST");
  await page.getByTestId("create-meeting").click();
  const { id } = await (await res).json();
  return id as string;
}

export async function joinMeeting(page: Page, meetingId: string, name?: string, password?: string) {
  await page.goto(`/m/${meetingId}`);
  if (name) await page.getByTestId("display-name").fill(name);
  if (password) await page.getByTestId("meeting-password").fill(password);
  await page.getByTestId("join-button").click();
}

export async function newGuest(browser: Browser) {
  const ctx = await browser.newContext({ permissions: ["camera", "microphone"] });
  return ctx.newPage();
}

export async function expectTiles(page: Page, count: number) {
  await expect(page.locator(".lk-participant-tile")).toHaveCount(count);
}

/** Upgrades the signed-in user to the Pro plan through the mock (test-mode) checkout. */
export async function upgradeToPro(page: Page) {
  await page.goto("/settings/billing");
  await expect(page.getByTestId("test-mode")).toBeVisible();
  await page.getByTestId("upgrade").click();
  await page.waitForURL(/billing\/checkout/);
  await page.getByTestId("mock-pay").click();
  await page.waitForURL(/settings\/billing/);
  await expect(page.getByTestId("current-plan")).toContainText("מקצועית");
  await page.goto("/dashboard");
}
