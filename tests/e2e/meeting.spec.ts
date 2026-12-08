import { expect, test } from "@playwright/test";
import { createMeeting, expectTiles, joinMeeting, newGuest, registerHost } from "./helpers";

test("host and guests meet: video tiles, general + private chat, screen share, leave", async ({ page, browser }) => {
  await registerHost(page, "דנה");
  const id = await createMeeting(page, { title: "ישיבת צוות" });

  // Host joins
  await joinMeeting(page, id);
  await expect(page.getByTestId("stage")).toBeVisible();
  await expectTiles(page, 1);

  // Guest 1 joins via link, no account
  const guest1 = await newGuest(browser);
  await joinMeeting(guest1, id, "יוסי");
  await expectTiles(guest1, 2);
  await expectTiles(page, 2);

  // Guest 2 joins
  const guest2 = await newGuest(browser);
  await joinMeeting(guest2, id, "Maya");
  await expectTiles(page, 3);

  // Free-plan countdown is shown
  await expect(page.getByTestId("time-left")).toBeVisible();

  // General chat: host → everyone
  await page.getByTestId("toggle-chat").click();
  await page.getByTestId("chat-input").fill("שלום לכולם");
  await page.getByTestId("chat-send").click();
  await expect(guest1.getByTestId("chat-badge")).toHaveText("1");
  await guest1.getByTestId("toggle-chat").click();
  await expect(guest1.getByTestId("chat-message").filter({ hasText: "שלום לכולם" })).toBeVisible();
  await guest2.getByTestId("toggle-chat").click();
  await expect(guest2.getByTestId("chat-message").filter({ hasText: "שלום לכולם" })).toBeVisible();

  // Private chat: guest1 → host only
  await guest1.getByTestId("chat-recipient").selectOption({ label: "דנה" });
  await guest1.getByTestId("chat-input").fill("הודעה פרטית");
  await guest1.getByTestId("chat-send").click();
  await expect(page.getByTestId("chat-message").filter({ hasText: "הודעה פרטית" })).toBeVisible();
  // Give the network a moment, then make sure guest2 did NOT get it
  await guest2.waitForTimeout(1500);
  await expect(guest2.getByTestId("chat-message").filter({ hasText: "הודעה פרטית" })).toHaveCount(0);

  // Mute / camera toggles
  await page.getByTestId("toggle-mic").click();
  await page.getByTestId("toggle-camera").click();
  await page.getByTestId("toggle-people").click();
  await expect(page.getByTestId("participant-row")).toHaveCount(3);

  // Speaker view toggle
  await guest2.getByTestId("toggle-layout").click();
  await expect(guest2.getByTestId("speaker-layout")).toBeVisible();

  // Screen share by guest1 → others see the speaker layout: the shared screen, with guest1's camera
  // floating over it (presenter view) and the other cameras beside it
  await guest1.getByTestId("toggle-screen").click();
  await expect(page.getByTestId("speaker-layout")).toBeVisible();
  await expect(page.getByTestId("presenter-bubble")).toBeVisible();
  await expectTiles(page, 3);

  // Leave
  await guest2.getByTestId("leave").click();
  await expect(guest2.getByTestId("left-screen")).toBeVisible();
  // The shared screen and the host's camera remain (the presenter's camera is in the bubble)
  await expectTiles(page, 2);
  await expect(page.getByTestId("presenter-bubble")).toBeVisible();
});

test("password-protected meeting rejects a wrong password", async ({ page, browser }) => {
  await registerHost(page);
  const id = await createMeeting(page, { password: "secret1" });
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Guest", "wrong");
  await expect(guest.getByTestId("join-error")).toBeVisible();
  await guest.getByTestId("meeting-password").fill("secret1");
  await guest.getByTestId("join-button").click();
  await expect(guest.getByTestId("stage")).toBeVisible();
});

test("unknown meeting shows a friendly error", async ({ page }) => {
  await page.goto("/m/zzzzzzzzzzzz");
  await expect(page.getByTestId("meeting-not-found")).toBeVisible();
});

test("Hebrew is RTL and English is LTR", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("new-meeting")).toHaveText("פגישה חדשה");
  await page.getByRole("button", { name: "שפה" }).click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.getByTestId("new-meeting")).toHaveText("New meeting");
});
