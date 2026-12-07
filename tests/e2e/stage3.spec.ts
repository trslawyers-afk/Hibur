import { expect, test } from "@playwright/test";
import { createMeeting, registerHost } from "./helpers";

test("privacy: export my data, then delete the account", async ({ page }) => {
  await registerHost(page, "פרטית");
  await createMeeting(page, { title: "פגישה למחיקה", password: "secret12" });
  const email = await page.evaluate(async () => {
    const r = await fetch("/api/account/export");
    return (await r.json()).account.email as string;
  });

  await page.getByTestId("nav-privacy").click();
  const exp = await page.request.get("/api/account/export");
  expect(exp.status()).toBe(200);
  expect(exp.headers()["content-disposition"]).toContain("attachment");
  const data = await exp.json();
  expect(data.account.email).toBe(email);
  expect(data.meetings[0].title).toBe("פגישה למחיקה");
  expect(data.meetings[0].hasPassword).toBe(true);
  expect(JSON.stringify(data)).not.toContain("passwordHash");
  expect(JSON.stringify(data)).not.toContain("$argon2");

  // Wrong password → refused
  await page.getByTestId("delete-password").fill("wrong-password");
  await page.getByTestId("delete-understand").check();
  page.once("dialog", (d) => d.accept());
  await page.getByTestId("delete-account").click();
  await expect(page.getByText("הסיסמה שגויה")).toBeVisible();

  await page.getByTestId("delete-password").fill("password123");
  page.once("dialog", (d) => d.accept());
  await page.getByTestId("delete-account").click();
  await page.waitForURL((u) => !u.pathname.includes("settings"));

  // The account is gone: logging in fails
  await page.goto("/login");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill("password123");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator("p[role=alert]")).toBeVisible();
});

test("privacy policy template is linked from registration", async ({ page }) => {
  await page.goto("/register");
  const link = page.getByRole("link", { name: "מדיניות הפרטיות" });
  await expect(link).toHaveAttribute("href", /\/privacy$/);
  await page.goto("/privacy");
  await expect(page.getByTestId("policy-template")).toBeVisible();
  await page.goto("/en/privacy");
  await expect(page.locator("h1")).toContainText("privacy policy");
});
