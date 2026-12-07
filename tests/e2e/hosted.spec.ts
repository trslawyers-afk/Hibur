import { expect, test } from "@playwright/test";
import { createMeeting, expectTiles, joinMeeting, newGuest, registerHost, upgradeToPro } from "./helpers";

/**
 * Hosted mode (Vercel + hosted database + LiveKit Cloud, see docs/vercel.md): no recording storage.
 * Runs only against such a server: E2E_HOSTED=1 E2E_BASE_URL=... npx playwright test hosted
 */
test.skip(!process.env.E2E_HOSTED, "only for a hosted (Vercel-mode) server");

test("hosted mode: meeting works and recording is not offered", async ({ page, browser }) => {
  await registerHost(page, "מארחת בענן");
  await upgradeToPro(page);
  const id = await createMeeting(page, { title: "פגישה בענן" });
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "אורח");
  await expectTiles(page, 2);
  await expectTiles(guest, 2);
  await expect(page.getByTestId("toggle-chat")).toBeVisible();
  // Pro plan normally records; without storage the button is hidden
  await expect(page.getByTestId("toggle-record")).toHaveCount(0);
});
