import path from "node:path";
import { expect, test } from "@playwright/test";
import { createMeeting, joinMeeting, newGuest, registerHost, upgradeToPro } from "./helpers";

// The fake microphone plays a short Hebrew sentence (generated with espeak-ng)
test.use({
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${path.join(__dirname, "fixtures", "hebrew-speech.wav")}`,
      "--autoplay-policy=no-user-gesture-required",
    ],
  },
});

test("recording → Hebrew transcript + summary, visible to the owner only", async ({ page, browser }) => {
  // First run loads the Whisper model; on a regular CPU this takes a few minutes
  test.setTimeout(Number(process.env.AI_TIMEOUT ?? 600_000));
  await registerHost(page, "מתמללת");
  await upgradeToPro(page);
  const id = await createMeeting(page, { title: "ישיבת דוח רבעוני" });
  await joinMeeting(page, id);
  await expect(page.locator(".lk-participant-tile")).toHaveCount(1);
  await page.getByTestId("toggle-record").click();
  await page.getByTestId("record-confirm").click();
  await expect(page.getByTestId("recording-indicator")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(Number(process.env.REC_WAIT ?? 15_000));
  await page.getByTestId("toggle-record").click();
  await expect(page.getByTestId("recording-indicator")).toBeHidden({ timeout: 30_000 });

  // The recordings list shows the AI job, then the result
  await page.goto("/dashboard/recordings");
  await expect(page.getByTestId("transcript-status").first()).toContainText(/ממתין|מתמלל|מסכם|מוכנ|מוכן/, { timeout: 120_000 });
  await expect(page.getByTestId("transcript-status").first()).toContainText(/מוכנ|מוכן/, { timeout: test.info().timeout - 60_000 });

  await page.getByTestId("open-transcript").first().click();
  await page.waitForURL(/dashboard\/recordings\/[0-9a-f-]{36}/);
  const rid = page.url().split("/").pop()!;
  const segments = page.getByTestId("segments");
  await expect(segments.locator("li").first()).toBeVisible();
  // Real Hebrew text came out of the model
  expect(await segments.innerText()).toMatch(/[֐-׿]{2,}/);
  await expect(page.getByTestId("summary")).toBeVisible();
  console.log("transcript:", await segments.innerText());
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, "transcript.png"), fullPage: true });

  const txt = await page.request.get(`/api/recordings/${rid}/transcript?format=txt`);
  expect(txt.status()).toBe(200);
  expect(await txt.text()).toContain("ישיבת דוח רבעוני");
  const vtt = await page.request.get(`/api/recordings/${rid}/transcript?format=vtt`);
  expect((await vtt.text()).startsWith("WEBVTT")).toBe(true);

  // Another signed-in user gets nothing
  const other = await newGuest(browser);
  await registerHost(other, "סקרן");
  expect((await other.request.get(`/api/recordings/${rid}/transcript?format=json`)).status()).toBe(404);
  expect((await other.request.post(`/api/recordings/${rid}/transcribe`)).status()).toBe(404);
  const otherPage = await other.goto(`/dashboard/recordings/${rid}`);
  expect(otherPage?.status()).toBe(404);

  // The owner can delete the transcript
  page.once("dialog", (d) => d.accept());
  await page.getByTestId("delete-transcript").click();
  await expect(page.getByTestId("segments")).toBeHidden();
  expect((await page.request.get(`/api/recordings/${rid}/transcript`)).status()).toBe(404);
});
