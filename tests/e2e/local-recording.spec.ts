import { expect, test } from "@playwright/test";
import { createMeeting, expectTiles, joinMeeting, newGuest, registerHost, upgradeToPro } from "./helpers";

/** Only runs against a server without recording storage (STORAGE_PROVIDER=none, as in the free hosted setup) */
test("without cloud storage the host records on their computer, with everyone's consent", async ({ page, browser }) => {
  test.skip(process.env.E2E_LOCAL_RECORDING !== "1", "needs a server with STORAGE_PROVIDER=none");
  await registerHost(page, "מקליטה");
  await upgradeToPro(page);
  const id = await createMeeting(page, { title: "פגישת בדיקה" });
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Guest");
  await expectTiles(page, 2);

  await page.getByTestId("toggle-record").click();
  await expect(page.getByTestId("record-dialog")).toContainText("במחשב שלך");
  await page.getByTestId("record-confirm").click();
  await expect(page.getByTestId("recording-indicator")).toBeVisible({ timeout: 30_000 });
  await expect(guest.getByTestId("consent-dialog")).toBeVisible();
  await guest.getByTestId("consent-accept").click();
  await page.waitForTimeout(3000);

  // Stopping saves a video file on the computer and clears the notice for everyone
  const download = page.waitForEvent("download");
  await page.getByTestId("toggle-record").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^פגישת בדיקה .+\.(mp4|webm)$/);
  const path = await file.path();
  const { statSync } = await import("node:fs");
  expect(statSync(path).size).toBeGreaterThan(10_000);
  await expect(page.getByTestId("toast")).toContainText("ההורדות");
  await expect(page.getByTestId("recording-indicator")).toBeHidden();
  await expect(guest.getByTestId("recording-indicator")).toBeHidden();

  // Leaving while recording also saves the file and clears the notice
  await page.getByTestId("toggle-record").click();
  await page.getByTestId("record-confirm").click();
  await expect(guest.getByTestId("recording-indicator")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  const download2 = page.waitForEvent("download");
  await page.getByTestId("leave").click();
  await page.getByTestId("leave-only").click();
  expect((await download2).suggestedFilename()).toMatch(/\.(mp4|webm)$/);
  await expect(guest.getByTestId("recording-indicator")).toBeHidden({ timeout: 15_000 });
});
