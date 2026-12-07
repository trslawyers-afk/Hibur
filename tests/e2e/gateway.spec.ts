import { expect, test, devices } from "@playwright/test";
import { createMeeting, registerHost } from "./helpers";

/**
 * The HTTPS gateway (Caddy) used for phones and the mobile/desktop apps:
 * app + video server on one secure address. The certificate comes from the local
 * development CA, which the test browser does not know, hence ignoreHTTPSErrors.
 */
const GATEWAY = process.env.GATEWAY_URL ?? "https://localhost:8443";
test.use({ baseURL: GATEWAY, ignoreHTTPSErrors: true });

test("meeting over the HTTPS gateway, with a phone-sized guest", async ({ page, browser }) => {
  await registerHost(page, "מארחת מאובטחת");
  const id = await createMeeting(page, { title: "בדיקת HTTPS" });
  await page.goto(`/m/${id}`);
  await page.getByTestId("join-button").click();
  await expect(page.getByTestId("stage")).toBeVisible();

  // A phone (Pixel 7 screen) joins through the same secure address
  const phoneCtx = await browser.newContext({
    ...devices["Pixel 7"],
    baseURL: GATEWAY,
    ignoreHTTPSErrors: true,
    permissions: ["camera", "microphone"],
  });
  const phone = await phoneCtx.newPage();
  await phone.goto(`/m/${id}`);
  await phone.getByTestId("display-name").fill("טלפון");
  await phone.getByTestId("join-button").click();
  await expect(phone.getByTestId("stage")).toBeVisible();

  // Media flows through LiveKit reached via wss://<gateway>/rtc
  await expect(page.locator(".lk-participant-tile")).toHaveCount(2);
  await expect(phone.locator(".lk-participant-tile")).toHaveCount(2);

  // The control bar fits on a phone screen (nothing wider than the viewport)
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  if (process.env.SCREENSHOT_DIR) await phone.screenshot({ path: `${process.env.SCREENSHOT_DIR}/phone.png` });

  // Chat works across the gateway too
  await phone.getByTestId("toggle-chat").click();
  await phone.getByTestId("chat-input").fill("שלום מהטלפון");
  await phone.getByTestId("chat-send").click();
  await page.getByTestId("toggle-chat").click();
  await expect(page.getByTestId("chat-messages")).toContainText("שלום מהטלפון");
  await phoneCtx.close();
});
