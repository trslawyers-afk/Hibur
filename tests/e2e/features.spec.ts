import { expect, test, type Page } from "@playwright/test";
import { createMeeting, expectTiles, joinMeeting, newGuest, registerHost, upgradeToPro } from "./helpers";

/** Number of non-white pixels on the whiteboard canvas */
async function inkPixels(page: Page) {
  return page.getByTestId("wb-canvas").evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 200 || d[i + 1] < 200 || d[i + 2] < 200) n++;
    return n;
  });
}

async function drawLine(page: Page) {
  const box = (await page.getByTestId("wb-canvas").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width * (0.2 + i * 0.05), box.y + box.height * 0.5, { steps: 2 });
  await page.mouse.up();
}

async function openMore(page: Page, item: string) {
  await page.getByTestId("toggle-more").click();
  await page.getByTestId(item).click();
}

test("raise hand and reactions", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);

  await guest.getByTestId("toggle-reactions").click();
  await guest.getByTestId("toggle-hand").click();
  await expect(page.getByTestId("hands-count")).toContainText("1");
  await expect(page.getByTestId("hand-badge")).toHaveCount(1);

  // The host lowers it from the participants list
  await page.getByTestId("hands-count").click();
  await page.getByTestId("lower-hand").click();
  await expect(page.getByTestId("hands-count")).toHaveCount(0);
  await expect(guest.getByTestId("hand-badge")).toHaveCount(0);

  // Reactions float on everyone's screen
  await guest.getByTestId("toggle-reactions").click();
  await guest.getByTestId("react-👍").click();
  await expect(page.getByTestId("reaction").filter({ hasText: "👍" })).toHaveCount(1);
});

test("shared whiteboard: the host's board opens for everyone, drawings sync, late joiners get the board", async ({
  page,
  browser,
}) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);

  await page.getByTestId("toggle-whiteboard").click();
  await expect(guest.getByTestId("whiteboard")).toBeVisible();

  await drawLine(page);
  await expect.poll(() => inkPixels(guest)).toBeGreaterThan(50);

  // The guest draws too; the host sees both lines
  const hostBefore = await inkPixels(page);
  const box = (await guest.getByTestId("wb-canvas").boundingBox())!;
  await guest.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.1);
  await guest.mouse.down();
  await guest.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.9, { steps: 10 });
  await guest.mouse.up();
  await expect.poll(() => inkPixels(page)).toBeGreaterThan(hostBefore);

  const late = await newGuest(browser);
  await joinMeeting(late, id, "Late");
  await expect(late.getByTestId("whiteboard")).toBeVisible();
  await expect.poll(() => inkPixels(late)).toBeGreaterThan(50);

  // Clear (host only)
  await expect(guest.getByTestId("wb-clear")).toHaveCount(0);
  page.once("dialog", (d) => d.accept());
  await page.getByTestId("wb-clear").click();
  await expect.poll(() => inkPixels(guest)).toBe(0);
});

test("polls: host asks, participants vote, results update", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);

  await page.getByTestId("toggle-polls").click();
  await page.getByTestId("poll-new").click();
  await page.getByTestId("poll-question").fill("מתי נפגשים?");
  await page.getByTestId("poll-option").nth(0).fill("ראשון");
  await page.getByTestId("poll-option").nth(1).fill("שני");
  await page.getByTestId("poll-start").click();

  // The guest's poll panel opens by itself
  await expect(guest.getByTestId("polls-panel")).toBeVisible();
  await guest.getByTestId("poll-choice").nth(1).click();
  await expect(page.getByTestId("poll-count").nth(1)).toContainText("1 (100%)");

  await page.getByTestId("poll-end").click();
  await expect(guest.getByTestId("poll")).toContainText("הסתיים");
  await expect(guest.getByTestId("poll-choice").first()).toBeDisabled();
});

test("breakout rooms: host splits the meeting and brings everyone back", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const a = await newGuest(browser);
  await joinMeeting(a, id, "Alice");
  const b = await newGuest(browser);
  await joinMeeting(b, id, "Bob");
  await expectTiles(page, 3);

  await openMore(page, "more-breakout");
  await page.getByTestId("breakout-count").selectOption("2");
  await page.getByTestId("breakout-auto").click();
  await page.getByTestId("breakout-open").click();

  // Guests are moved automatically after the countdown (or right away with the button)
  await a.getByTestId("breakout-join").click();
  await expect(a.getByTestId("breakout-back-header")).toBeVisible({ timeout: 30_000 });
  await expect(b.getByTestId("breakout-back-header")).toBeVisible({ timeout: 30_000 });
  await expectTiles(a, 1);
  await expectTiles(page, 1);

  // Everyone comes back when the host closes the rooms
  await page.getByTestId("breakout-close").click();
  await expect(a.getByTestId("breakout-back-header")).toHaveCount(0, { timeout: 30_000 });
  await expect(b.getByTestId("breakout-back-header")).toHaveCount(0, { timeout: 30_000 });
  await expectTiles(page, 3);
});

test("captions: the host turns them on for everyone", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);

  await guest.getByTestId("toggle-more").click();
  await expect(guest.getByTestId("more-captions")).toHaveCount(0);
  await guest.keyboard.press("Escape");

  await openMore(page, "more-captions");
  await page.getByTestId("captions-confirm").click();
  await expect(guest.getByTestId("captions-on")).toBeVisible();
  await openMore(page, "more-captions");
  await expect(guest.getByTestId("captions-on")).toHaveCount(0);
});

test("background panel: choices are remembered", async ({ page }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  await expect(page.getByTestId("stage")).toBeVisible();
  await openMore(page, "more-background");
  await expect(page.getByTestId("background-panel")).toBeVisible();
  await expect(page.getByTestId("bg-preset")).toHaveCount(6);
  await page.getByTestId("bg-blur-light").click();
  const saved = await page.evaluate(() => localStorage.getItem("hibur.background"));
  expect(JSON.parse(saved!)).toEqual({ mode: "blur", strength: "light" });

  // A picture background is shown the right way round in my own view (not mirrored)
  await page.getByTestId("bg-preset").first().click();
  await expect(page.getByTestId("stage")).toHaveAttribute("data-unmirror-self", "true");
  const selfVideo = page.locator('.lk-participant-media-video[data-lk-local-participant="true"][data-lk-source="camera"]');
  await expect(selfVideo).toHaveCSS("transform", "none");
  await page.getByTestId("bg-none").click();
  await expect(page.getByTestId("stage")).not.toHaveAttribute("data-unmirror-self", "true");
});

test("branding: a Pro host's logo and color appear in their meetings", async ({ page, browser }) => {
  await registerHost(page, "משרד");
  await page.goto("/settings/branding");
  await expect(page.getByTestId("branding-upgrade")).toBeVisible();

  await upgradeToPro(page);
  await page.goto("/settings/branding");
  // A tiny red PNG as the logo
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAJ0lEQVR4nGM8ISfHMBCAaUBsHbV41OJRi0ctHrV41OJRi0ctHhAAAF+MASwoT9QRAAAAAElFTkSuQmCC",
    "base64",
  );
  await page.getByTestId("logo-file").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await expect(page.getByTestId("logo-preview")).toBeVisible();
  await page.getByTestId("brand-color").fill("#7c3aed");
  await page.getByTestId("branding-save").click();
  await expect(page.getByTestId("branding-saved")).toBeVisible();

  await page.goto("/dashboard");
  const id = await createMeeting(page);
  const guest = await newGuest(browser);
  await guest.goto(`/m/${id}`);
  await expect(guest.getByTestId("brand-logo")).toBeVisible();
  const btnColor = await guest.getByTestId("join-button").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(btnColor).toBe("rgb(124, 58, 237)");
  await joinMeeting(guest, id, "Dana");
  await expect(guest.getByTestId("stage")).toBeVisible();
  await expect(guest.getByTestId("brand-logo")).toBeVisible();
});
