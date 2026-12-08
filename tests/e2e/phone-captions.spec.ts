import { devices, expect, test } from "@playwright/test";
import { createMeeting, joinMeeting, newGuest, registerHost, expectTiles } from "./helpers";

/** Needs a server with a speech-to-text model configured (STT_API_KEY) */
test("on a phone, my speech becomes captions through the server", async ({ browser }) => {
  test.skip(process.env.E2E_SERVER_CAPTIONS !== "1", "needs STT_API_KEY on the server");
  const phone = await browser.newContext({ ...devices["Pixel 7"], permissions: ["camera", "microphone"] });
  const page = await phone.newPage();
  await registerHost(page, "דוברת בטלפון");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Guest");
  await expectTiles(page, 2);

  await page.getByTestId("toggle-more").click();
  await page.getByTestId("more-captions").click();
  await page.getByTestId("captions-confirm").click();
  await expect(page.getByTestId("captions-on")).toBeVisible();
  // The fake microphone plays a tone: it is sent as speech, and the text reaches everyone
  await expect(page.getByTestId("captions")).toContainText("שלום מהטלפון", { timeout: 30_000 });
  await expect(guest.getByTestId("captions")).toContainText("דוברת בטלפון", { timeout: 15_000 });
  await phone.close();
});
