import { expect, test } from "@playwright/test";
import { createMeeting, expectTiles, joinMeeting, newGuest, registerHost, upgradeToPro } from "./helpers";


test("waiting room: guest waits until the host admits; a denied guest cannot enter", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  await page.getByTestId("opt-waiting-room").check();
  const id = await createMeeting(page, { title: "עם חדר המתנה" });
  await joinMeeting(page, id);
  await expectTiles(page, 1);

  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "אורחת");
  await expect(guest.getByTestId("waiting-screen")).toBeVisible();

  const notice = page.getByTestId("waiting-notice");
  await expect(notice).toContainText("אורחת");
  await notice.getByTestId("admit").click();
  await expect(guest.getByTestId("stage")).toBeVisible();
  await expectTiles(page, 2);

  const intruder = await newGuest(browser);
  await joinMeeting(intruder, id, "פולש");
  await expect(intruder.getByTestId("waiting-screen")).toBeVisible();
  await notice.getByTestId("deny").click();
  await expect(intruder.getByTestId("join-error")).toBeVisible();
  await expectTiles(page, 2);
});

test("host controls: mute all, co-host promotion, remove participant, end for all", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const a = await newGuest(browser);
  await joinMeeting(a, id, "Alice");
  const b = await newGuest(browser);
  await joinMeeting(b, id, "Bob");
  await expectTiles(page, 3);

  // Mute all
  await page.getByTestId("toggle-people").click();
  await page.getByTestId("mute-all").click();
  await expect(a.getByTestId("toggle-mic")).toHaveAttribute("aria-label", "ביטול השתקה");
  await expect(b.getByTestId("toggle-mic")).toHaveAttribute("aria-label", "ביטול השתקה");

  // A guest cannot moderate (API rejects it)
  const forbidden = await a.evaluate(async (meetingId) => {
    const r = await fetch(`/api/meetings/${meetingId}/moderate`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer fake" },
      body: JSON.stringify({ action: "mute_all" }),
    });
    return r.status;
  }, id);
  expect(forbidden).toBe(401);

  // Promote Alice to co-host → she sees host tools
  const aliceRow = page.locator('[data-testid="participant-row"][data-name="Alice"]');
  await aliceRow.getByTestId("make-cohost").click();
  await expect(aliceRow.getByTestId("role-badge")).toBeVisible();
  await a.getByTestId("toggle-people").click();
  await expect(a.getByTestId("mute-all")).toBeVisible();

  // Co-host Alice removes Bob
  a.once("dialog", (d) => d.accept());
  await a.locator('[data-testid="participant-row"][data-name="Bob"]').getByTestId("remove-participant").click();
  await expect(b.getByTestId("removed-text")).toBeVisible();
  await expectTiles(page, 2);

  // Host ends the meeting for everyone
  await page.getByTestId("leave").click();
  await page.getByTestId("end-for-all").click();
  await expect(a.getByTestId("left-screen")).toBeVisible();
  await expect(page.getByTestId("left-screen")).toBeVisible();
});

test("free plan cannot record; Pro records with participant consent and only the owner can download", async ({ page, browser }) => {
  await registerHost(page, "מקליטה");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  await page.getByTestId("toggle-record").click();
  await page.getByTestId("record-confirm").click();
  await expect(page.getByTestId("toast")).toContainText("בתוכנית המקצועית");
  await page.getByTestId("leave").click();
  await page.getByTestId("leave-only").click();

  await upgradeToPro(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Guest");
  await expectTiles(page, 2);

  await page.getByTestId("toggle-record").click();
  await page.getByTestId("record-confirm").click();
  await expect(page.getByTestId("recording-indicator")).toBeVisible({ timeout: 30_000 });
  // Host started it → no dialog for host; the guest must consent
  await expect(guest.getByTestId("consent-dialog")).toBeVisible();
  await guest.getByTestId("consent-accept").click();
  await expect(guest.getByTestId("consent-dialog")).toBeHidden();

  // A late joiner must also consent; declining leaves the meeting
  const late = await newGuest(browser);
  await joinMeeting(late, id, "Late");
  await expect(late.getByTestId("consent-dialog")).toBeVisible();
  await late.getByTestId("consent-decline").click();
  await expect(late.getByTestId("left-screen")).toBeVisible();

  await page.waitForTimeout(Number(process.env.REC_WAIT ?? 20000));
  await page.getByTestId("toggle-record").click();
  await expect(page.getByTestId("recording-indicator")).toBeHidden({ timeout: 30_000 });

  // Wait until the recording is processed (egress webhook)
  await page.goto("/dashboard/recordings");
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("recording-row").first()).toHaveAttribute("data-status", "ready", { timeout: 1000 });
  }).toPass({ timeout: 90_000 });

  const href = await page.getByTestId("download-recording").first().getAttribute("href");
  const ownerRes = await page.request.get(href!);
  expect(ownerRes.status()).toBe(200);
  expect(ownerRes.headers()["content-type"]).toContain("video/mp4");
  expect((await ownerRes.body()).length).toBeGreaterThan(10_000);

  // Someone else (logged-in, different account) cannot access it
  const other = await newGuest(browser);
  await registerHost(other, "זר");
  const otherRes = await other.request.get(href!);
  expect(otherRes.status()).toBe(404);
});

test("scheduling: recurring meeting, calendar file and email invitations", async ({ page }) => {
  await registerHost(page, "מתזמנת");
  await page.getByTestId("opt-schedule").check();
  await page.getByTestId("sched-date").fill("2030-03-04");
  await page.getByTestId("sched-time").fill("10:30");
  await page.getByTestId("sched-repeat").selectOption("weekly");
  const id = await createMeeting(page, { title: "ישיבה שבועית" });
  await expect(page.getByTestId("meeting-when").first()).toContainText("שבועית");

  const ics = await page.request.get(`/api/meetings/${id}/ics`);
  expect(ics.headers()["content-type"]).toContain("text/calendar");
  const body = await ics.text();
  expect(body).toContain("RRULE:FREQ=WEEKLY;COUNT=10");
  expect(body).toContain(`/m/${id}`);

  const to = `invitee-${Date.now()}@example.com`;
  await page.getByTestId("invite-open").first().click();
  await page.getByTestId("invite-emails").fill(to);
  await page.getByTestId("invite-send").click();
  await expect(page.getByTestId("invite-status")).toContainText("1");

  // Mailpit (local mail catcher) received it with the .ics attachment
  const mail = await (await page.request.get(`http://localhost:8025/api/v1/search?query=to:${encodeURIComponent(to)}`)).json();
  expect(mail.messages.length).toBe(1);
  expect(mail.messages[0].Subject).toContain("ישיבה שבועית");
  expect(mail.messages[0].Attachments).toBe(1);
});

test("participants typed when creating a meeting get an email invitation", async ({ page }) => {
  await registerHost(page, "מזמינה");
  const stamp = Date.now();
  const guest = `guest-${stamp}@example.com`;
  const cohost = `cohost-${stamp}@example.com`;
  await page.getByTestId("opt-participants").fill(`${guest}, ${guest.toUpperCase()}`);
  await page.getByTestId("opt-cohosts").fill(cohost);
  await createMeeting(page, { title: "פגישת צוות" });
  await expect(page.getByTestId("create-invite-status")).toContainText("2");

  for (const to of [guest, cohost]) {
    await expect
      .poll(async () => (await (await page.request.get(`http://localhost:8025/api/v1/search?query=to:${encodeURIComponent(to)}`)).json()).messages.length)
      .toBe(1);
  }

  // A wrong address is caught before the meeting is created
  await page.getByTestId("opt-participants").fill("not-an-email");
  await page.getByTestId("create-meeting").click();
  await expect(page.getByText("אחת מכתובות המשתתפים לא תקינה")).toBeVisible();
});

test("billing: upgrade and cancel (test mode)", async ({ page }) => {
  await registerHost(page);
  await upgradeToPro(page);
  await expect(page.getByTestId("plan-badge")).toContainText("מקצועית");
  await page.goto("/settings/billing");
  page.once("dialog", (d) => d.accept());
  await page.getByTestId("cancel-subscription").click();
  await expect(page.getByTestId("current-plan")).toContainText("חינמית");
});
