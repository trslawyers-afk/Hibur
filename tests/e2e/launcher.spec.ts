import path from "node:path";
import { expect, test } from "@playwright/test";

/** The server picker used by the desktop and mobile apps (apps/launcher/index.html). */
test.use({ locale: "he-IL" });

const launcher = "file://" + path.join(__dirname, "..", "..", "apps", "launcher", "index.html");

test("launcher: validates, remembers the server, and comes back with a message if it fails", async ({ page }) => {
  await page.goto(launcher);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.locator("#url").fill("ftp://nope");
  await page.locator("#go").click();
  await expect(page.locator("#err")).toContainText("כתובת לא תקינה");

  // http is accepted only for localhost (camera needs HTTPS elsewhere)
  await page.locator("#url").fill("http://192.168.1.5:3000");
  await page.locator("#go").click();
  await expect(page.locator("#err")).toContainText("כתובת לא תקינה");

  await page.locator("#url").fill("http://localhost:3000/");
  await page.locator("#go").click();
  await page.waitForURL("http://localhost:3000/");
  await expect(page.getByTestId("create-meeting").or(page.locator("h1"))).toBeVisible();

  // Returning to the launcher in the same session (as after a load error) shows the form + message
  await page.goto(launcher);
  await expect(page.locator("#url")).toHaveValue("http://localhost:3000");
  await expect(page.locator("#err")).toContainText("לא הצלחנו להתחבר");
});
