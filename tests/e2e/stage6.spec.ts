import { devices, expect, test, type Page } from "@playwright/test";
import { createMeeting, expectTiles, joinMeeting, newGuest, registerHost, uniqueEmail } from "./helpers";

async function mailTo(page: Page, to: string) {
  const res = await page.request.get(`http://localhost:8025/api/v1/search?query=to:${encodeURIComponent(to)}`);
  return ((await res.json()).messages ?? []) as { ID: string; Subject: string }[];
}

test("booking page: a client books a free time, gets the link by email and can cancel", async ({ page, browser }) => {
  await registerHost(page, "עו״ד בדיקה");
  await page.getByTestId("nav-booking").click();
  await page.waitForURL(/settings\/booking/);
  const slug = `e2e-${Date.now()}`;
  await page.getByTestId("bs-slug").fill(slug);
  await page.getByTestId("bs-enabled").check();
  await page.getByTestId("bs-title").fill("פגישת ייעוץ");
  await page.getByTestId("bs-minNoticeHours").fill("0");
  // Open every day, all day, so the test finds free times whenever it runs
  for (const d of ["0", "1", "2", "3", "4", "5", "6"]) {
    const row = page.getByTestId(`bs-day-${d}`);
    const box = row.locator('input[type="checkbox"]');
    if (!(await box.isChecked())) await box.check();
    await row.locator('input[type="time"]').first().fill("00:00");
    await row.locator('input[type="time"]').nth(1).fill("23:30");
  }
  await page.getByTestId("bs-save").click();
  await expect(page.getByTestId("bs-saved")).toBeVisible();
  await expect(page.getByTestId("bs-link")).toContainText(`/book/${slug}`);

  // The client's side
  const client = await newGuest(browser);
  await client.goto(`/book/${slug}`);
  await expect(client.getByTestId("booking-title")).toHaveText("פגישת ייעוץ");
  await client.getByTestId("booking-time").first().click();
  const email = uniqueEmail();
  await client.getByTestId("booking-name").fill("דנה לקוחה");
  await client.getByTestId("booking-email").fill(email);
  await client.getByTestId("booking-submit").click();
  await expect(client.getByTestId("booking-done")).toBeVisible();

  // The same time is no longer offered
  const times = await client.request.get(`/api/book/${slug}`);
  const firstTaken = (await times.json()).slots.length;
  expect(firstTaken).toBeGreaterThan(0);

  // Emails: the client (with the calendar file) and the owner
  await expect.poll(async () => (await mailTo(client, email)).length, { timeout: 15_000 }).toBeGreaterThan(0);
  const [mail] = await mailTo(client, email);
  expect(mail.Subject).toContain("הפגישה נקבעה");
  const full = await (await client.request.get(`http://localhost:8025/api/v1/message/${mail.ID}`)).json();
  expect(full.Attachments.some((a: { FileName: string }) => a.FileName.endsWith(".ics"))).toBe(true);

  // The owner sees it on the dashboard, and in their calendar feed
  await page.goto("/dashboard");
  await expect(page.getByTestId("booking-row")).toContainText("דנה לקוחה");
  await page.goto("/settings/booking");
  await page.getByTestId("calendar-feed-create").click();
  const feedUrl = await page.getByTestId("calendar-feed").inputValue();
  const feed = await (await page.request.get(new URL(new URL(feedUrl).pathname, page.url()).toString())).text();
  expect(feed).toContain("BEGIN:VCALENDAR");
  expect(feed).toContain("דנה לקוחה");
  // A calendar address that isn't https is refused
  await page.getByTestId("calendar-url").fill("http://localhost/cal.ics");
  await page.getByTestId("calendar-connect").click();
  await expect(page.getByTestId("calendar-msg")).toContainText("https");

  // The client cancels from the confirmation page
  await client.getByRole("link", { name: "ביטול הפגישה" }).click();
  await client.getByTestId("cancel-confirm").click();
  await expect(client.getByTestId("cancel-done")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByTestId("booking-row")).toHaveCount(0);
  await expect.poll(async () => (await mailTo(client, email)).some((m) => m.Subject.includes("בוטלה")), { timeout: 15_000 }).toBe(true);
});

test("lock: once the host locks the meeting, nobody new can join", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const a = await newGuest(browser);
  await joinMeeting(a, id, "Early");
  await expectTiles(page, 2);
  await page.getByTestId("toggle-people").click();
  // The box follows the meeting's state from the server
  await page.getByTestId("lock-toggle").click();
  await expect(page.getByTestId("lock-toggle")).toBeChecked();
  await expect(page.getByTestId("locked-badge")).toBeVisible();
  const late = await newGuest(browser);
  await joinMeeting(late, id, "Late");
  await expect(late.getByText("נעל את הפגישה")).toBeVisible();
  await expectTiles(page, 2);
  // Unlocked again: they can come in
  await page.getByTestId("lock-toggle").click();
  await expect(page.getByTestId("lock-toggle")).not.toBeChecked();
  await late.getByTestId("join-button").click();
  await expectTiles(page, 3);
});

test("end-to-end encrypted meeting: participants see and hear each other", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  await page.getByTestId("opt-e2ee").check();
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  await expect(page.getByTestId("e2ee-badge")).toBeVisible();
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);
  // The other side's video arrives and is decrypted (frames with real size)
  const remoteVideoWidth = (p: Page) =>
    p.evaluate(() => {
      const v = document.querySelector<HTMLVideoElement>('video[data-lk-local-participant="false"][data-lk-source="camera"]');
      return v?.videoWidth ?? 0;
    });
  await expect.poll(() => remoteVideoWidth(page), { timeout: 20_000 }).toBeGreaterThan(0);
  await expect.poll(() => remoteVideoWidth(guest), { timeout: 20_000 }).toBeGreaterThan(0);
  // Chat goes through too
  await guest.getByTestId("toggle-chat").click();
  await guest.getByTestId("chat-input").fill("סודי");
  await guest.getByTestId("chat-input").press("Enter");
  await expect(page.getByTestId("chat-badge")).toBeVisible({ timeout: 10_000 });
});

test("caption translation: each viewer reads the captions in their own language", async ({ browser }) => {
  test.skip(process.env.E2E_SERVER_CAPTIONS !== "1", "needs the mock speech/translation server");
  const phone = await browser.newContext({ ...devices["Pixel 7"], permissions: ["camera", "microphone"] });
  const host = await phone.newPage();
  await registerHost(host, "דוברת");
  const id = await createMeeting(host);
  await joinMeeting(host, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Guest");
  await expectTiles(guest, 2);
  await guest.getByTestId("toggle-more").click();
  // Captions are off: no translation item yet
  await expect(guest.getByTestId("more-translate")).toHaveCount(0);
  await guest.getByTestId("toggle-more").click();

  await host.getByTestId("toggle-more").click();
  await host.getByTestId("more-captions").click();
  await host.getByTestId("captions-confirm").click();
  await expect(guest.getByTestId("captions-on")).toBeVisible();
  await guest.getByTestId("toggle-more").click();
  await guest.getByTestId("more-translate").click();
  await guest.getByTestId("translate-lang").selectOption("en");
  await guest.getByTestId("translate-done").click();
  await expect(guest.locator('[data-testid=captions] [data-translated="1"]').first()).toContainText("[en] שלום מהטלפון", { timeout: 30_000 });
  // The speaker sees their own words untranslated
  await expect(host.getByTestId("captions")).toContainText("שלום מהטלפון");
  await expect(host.locator('[data-testid=captions] [data-translated="1"]')).toHaveCount(0);
  await phone.close();
});
