import { expect, test, type Page } from "@playwright/test";
import { createMeeting, expectTiles, joinMeeting, newGuest, registerHost, uniqueEmail } from "./helpers";

async function openMore(page: Page, item: string) {
  await page.getByTestId("toggle-more").click();
  await page.getByTestId(item).click();
}

test("rename: people rename themselves, hosts rename others", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);

  await guest.getByTestId("toggle-people").click();
  await guest.getByTestId("rename-me").click();
  await guest.getByTestId("rename-input").fill("דנה כהן");
  await guest.getByTestId("rename-save").click();
  await page.getByTestId("toggle-people").click();
  await expect(page.locator('[data-testid="participant-row"][data-name="דנה כהן"]')).toHaveCount(1);
  // Remembered for the next meeting
  expect(await guest.evaluate(() => localStorage.getItem("hibur.displayName"))).toBe("דנה כהן");

  // The host renames the guest; the guest cannot rename the host
  await page.locator('[data-testid="participant-row"][data-name="דנה כהן"]').getByTestId("rename-other").click();
  await page.getByTestId("rename-input").fill("Dana K");
  await page.getByTestId("rename-save").click();
  await expect(guest.locator('[data-testid="participant-row"][data-name="Dana K"]')).toHaveCount(1);
  await expect(guest.getByTestId("rename-other")).toHaveCount(0);
});

test("timer: the host starts a countdown everyone sees", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);

  await guest.getByTestId("toggle-more").click();
  await expect(guest.getByTestId("more-timer")).toHaveCount(0);
  await guest.keyboard.press("Escape");

  await openMore(page, "more-timer");
  await page.getByTestId("timer-custom").fill("0.5");
  await page.getByTestId("timer-start").click();
  await expect(guest.getByTestId("timer")).toContainText(/0:[0-3]\d/);
  await expect(guest.getByTestId("timer")).toContainText("הזמן נגמר", { timeout: 45_000 });

  // Stopwatch, then stop
  await page.getByTestId("timer").click();
  await page.getByTestId("timer-stopwatch").click();
  await expect(guest.getByTestId("timer")).toContainText(/0:0\d/);
  await page.getByTestId("timer").click();
  await page.getByTestId("timer-stop").click();
  await expect(guest.getByTestId("timer")).toHaveCount(0);
});

test("presenter view: the presenter's camera floats over the shared screen", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);
  await guest.getByTestId("toggle-screen").click();
  await expect(page.getByTestId("presenter-bubble")).toBeVisible();
  await expect(page.getByTestId("presenter-bubble").locator("video")).toHaveCount(1);
  await guest.getByTestId("toggle-screen").click();
  await expect(page.getByTestId("presenter-bubble")).toHaveCount(0);
});

test("Q&A: ask, vote, answer", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);

  await openMore(guest, "more-qa");
  await guest.getByTestId("question-input").fill("מתי ההפסקה?");
  await guest.getByTestId("question-send").click();

  // The host sees a badge on "more", then the question
  await expect(page.getByTestId("toggle-more-badge")).toContainText("1");
  await openMore(page, "more-qa");
  await expect(page.getByTestId("question-text")).toHaveText("מתי ההפסקה?");
  await page.getByTestId("question-vote").click();
  await expect(guest.getByTestId("question-votes")).toHaveText("1");
  await page.getByTestId("question-answered").click();
  await expect(guest.getByTestId("question")).toContainText("נענתה");

  // A late joiner gets the questions
  const late = await newGuest(browser);
  await joinMeeting(late, id, "Late");
  await openMore(late, "more-qa");
  await expect(late.getByTestId("question-text")).toHaveText("מתי ההפסקה?");
});

test("chat files: send a file to everyone", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);

  await page.getByTestId("toggle-chat").click();
  await page.getByTestId("chat-file-input").setInputFiles({
    name: "סיכום.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hello from the host"),
  });
  await expect(page.getByTestId("chat-file-link")).toContainText("סיכום.txt");
  await expect(guest.getByTestId("chat-badge")).toHaveText("1");
  await guest.getByTestId("toggle-chat").click();
  const link = guest.getByTestId("chat-file-link");
  await expect(link).toContainText("סיכום.txt");
  const download = guest.waitForEvent("download");
  await link.click();
  const file = await download;
  const { readFile } = await import("node:fs/promises");
  expect(await readFile((await file.path())!, "utf8")).toBe("hello from the host");
});

test("noise removal: turned on from the menu and remembered", async ({ page }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  await expect(page.getByTestId("stage")).toBeVisible();
  const wasm = page.waitForResponse((r) => /\/noise\/rnnoise(_simd)?\.wasm$/.test(r.url()) && r.ok());
  await openMore(page, "more-noise");
  await wasm;
  // The microphone now goes through the noise filter
  await expect(page.getByTestId("stage")).toHaveAttribute("data-noise-filter", "on");
  expect(await page.evaluate(() => localStorage.getItem("hibur.noise"))).toBe("1");
  await page.getByTestId("toggle-more").click();
  await expect(page.getByTestId("more-noise")).toContainText("כיבוי");
  await page.getByTestId("more-noise").click();
  await expect(page.getByTestId("stage")).not.toHaveAttribute("data-noise-filter", "on");
});

test("meeting notes: captions are saved as a transcript for the owner", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page, { title: "ישיבת צוות" });
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  // This browser "hears" two sentences (speech recognition is not available in test browsers)
  await guest.addInitScript(() => {
    const phrases = [
      "בוקר טוב לכולם",
      "נדבר על התקציב של השנה הבאה",
      "אני מציעה שנכין טיוטה עד יום חמישי ונעבור עליה ביחד בישיבה הבאה שלנו בשבוע הבא",
    ];
    class FakeRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      onresult: ((e: unknown) => void) | null = null;
      onerror = null;
      onend = null;
      timers: number[] = [];
      start() {
        if (this.timers.length) return;
        phrases.forEach((p, i) => {
          this.timers.push(
            window.setTimeout(() => {
              const result = Object.assign([{ transcript: p }], { isFinal: true });
              this.onresult?.({ resultIndex: 0, results: [result] });
            }, 1500 + i * 1000),
          );
        });
      }
      stop() {}
      abort() {
        this.timers.forEach((t) => clearTimeout(t));
      }
    }
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FakeRecognition;
  });
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);

  await openMore(page, "more-captions");
  await expect(page.getByTestId("captions-save")).toBeChecked();
  await page.getByTestId("captions-confirm").click();
  await expect(guest.getByTestId("notes-on")).toBeVisible();
  await expect(page.getByTestId("captions")).toContainText("נעבור עליה ביחד");

  // Turning captions off ends the notes
  await openMore(page, "more-captions");
  await expect(guest.getByTestId("notes-on")).toHaveCount(0);

  await page.goto("/dashboard");
  await page.getByTestId("nav-notes").click();
  await page.getByTestId("notes-item").first().click();
  await expect(page.getByTestId("notes-lines")).toContainText("Dana: בוקר טוב לכולם");
  await expect(page.getByTestId("notes-lines")).toContainText("Dana: נדבר על התקציב של השנה הבאה");
  // When a summary service is set up (E2E_EXPECT_SUMMARY=1), its summary appears too
  if (process.env.E2E_EXPECT_SUMMARY) {
    await expect(async () => {
      await page.reload();
      await expect(page.getByTestId("action-items")).toContainText("להכין טיוטת תקציב", { timeout: 1000 });
    }).toPass({ timeout: 30_000 });
  }

  // Only the owner can open them
  const url = page.url();
  const stranger = await newGuest(browser);
  await registerHost(stranger, "זר");
  const res = await stranger.goto(url);
  expect(res?.status()).toBe(404);
});

test("co-hosts named by email get host tools when they join", async ({ page, browser }) => {
  const coEmail = uniqueEmail();
  const co = await newGuest(browser);
  await co.goto("/register");
  await co.locator('input[name="name"]').fill("יוסי");
  await co.locator('input[name="email"]').fill(coEmail);
  await co.locator('input[name="password"]').fill("password123");
  await co.locator('input[name="acceptPrivacy"]').check();
  await co.locator('button[type="submit"]').click();
  await co.waitForURL(/dashboard/);

  await registerHost(page, "מארח");
  await page.getByTestId("opt-cohosts").fill(coEmail.toUpperCase());
  const id = await createMeeting(page);
  await expect(page.getByTestId("cohosts-open")).toContainText("(1)");
  await joinMeeting(page, id);
  await joinMeeting(co, id);
  await expectTiles(page, 2);
  await co.getByTestId("toggle-people").click();
  await expect(co.getByTestId("mute-all")).toBeVisible();
  await expect(co.locator('[data-testid="participant-row"][data-name="יוסי"]').getByTestId("role-badge")).toBeVisible();
});
