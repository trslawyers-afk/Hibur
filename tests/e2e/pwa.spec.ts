import { expect, test, type Page } from "@playwright/test";
import { createMeeting, expectTiles, joinMeeting, newGuest, registerHost } from "./helpers";

test("installable app: manifest, icons, service worker, offline page", async ({ page, request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.name).toBe("חיבור");
  expect(manifest.display).toBe("standalone");
  expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  for (const icon of manifest.icons) expect((await request.get(icon.src)).status()).toBe(200);

  const sw = await request.get("/sw.js");
  expect(sw.status()).toBe(200);
  expect(sw.headers()["cache-control"]).toContain("no-store");
  expect((await request.get("/offline.html")).status()).toBe(200);

  await page.goto("/");
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(scope).toMatch(/\/$/);
});

/** Runs inside the floating window (a separate document the page opened) */
function inFloat<T>(page: Page, fn: string): Promise<T> {
  return page.evaluate((code) => {
    const w = (window as unknown as { documentPictureInPicture?: { window: Window | null } }).documentPictureInPicture?.window;
    if (!w) return null;
    return new Function("doc", code)(w.document);
  }, fn) as Promise<T>;
}

test("floating window opens with screen sharing, controls the meeting, closes when sharing stops", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);

  await page.getByTestId("toggle-screen").click();
  await expect.poll(() => inFloat<boolean>(page, 'return !!doc.querySelector("[data-testid=float-view]")')).toBe(true);
  await expect.poll(() => inFloat<boolean>(page, 'return !!doc.querySelector("[data-testid=float-sharing]")')).toBe(true);
  await expect.poll(() => inFloat<number>(page, 'return doc.querySelectorAll("[data-testid=float-tile]").length')).toBe(1);
  // A small preview of my shared screen, with live video
  await expect
    .poll(() => inFloat<number>(page, 'const v = doc.querySelector("[data-testid=float-screen] video"); return v ? v.videoWidth : 0'))
    .toBeGreaterThan(0);
  // Styles came along (Tailwind classes work in the floating window)
  expect(await inFloat<string>(page, 'return getComputedStyle(doc.body).overflow')).toBe("hidden");

  // Muting from the floating window mutes me in the meeting
  await inFloat(page, 'doc.querySelector("[data-testid=float-mic]").click()');
  await expect(page.getByTestId("toggle-mic")).toHaveAttribute("aria-label", "ביטול השתקה");

  // Stopping the share closes the window it opened
  await page.getByTestId("toggle-screen").click();
  await expect.poll(() => inFloat<boolean>(page, "return true")).toBe(null);

  // It can also be opened and closed from the "More" menu
  await page.getByTestId("toggle-more").click();
  await page.getByTestId("more-float").click();
  await expect.poll(() => inFloat<number>(page, 'return doc.querySelectorAll("[data-testid=float-tile]").length')).toBe(1);
  await page.getByTestId("toggle-more").click();
  await page.getByTestId("more-float").click();
  await expect.poll(() => inFloat<boolean>(page, "return true")).toBe(null);
});

test("always floating: turned on once, the floating window opens in every meeting", async ({ page, browser }) => {
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);

  await page.getByTestId("toggle-more").click();
  await page.getByTestId("more-float-always").click();
  await expect.poll(() => inFloat<number>(page, 'return doc.querySelectorAll("[data-testid=float-tile]").length')).toBe(1);
  // I see myself too, small, in the corner
  await expect.poll(() => inFloat<boolean>(page, 'return !!doc.querySelector("[data-testid=float-self] video, video[data-testid=float-self]")')).toBe(true);

  // Next time: the first click in the meeting opens it by itself, and it stays
  await page.reload();
  await page.getByTestId("join-button").click();
  await expectTiles(page, 2);
  expect(await inFloat<boolean>(page, "return true")).toBe(null);
  await page.getByTestId("toggle-mic").click();
  await expect.poll(() => inFloat<number>(page, 'return doc.querySelectorAll("[data-testid=float-tile]").length')).toBe(1);
});

test("phones: the speaker's video is ready to float over other apps", async ({ page, browser }) => {
  // A phone browser has no floating window, only video picture-in-picture
  await page.addInitScript(() => {
    delete (window as unknown as { documentPictureInPicture?: unknown }).documentPictureInPicture;
  });
  await registerHost(page, "מארח");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const guest = await newGuest(browser);
  await joinMeeting(guest, id, "Dana");
  await expectTiles(page, 2);

  const video = page.getByTestId("float-video");
  await expect(video).toHaveAttribute("autopictureinpicture", "");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(640);
  // The speaker fills it, and I am in a small framed box in the corner
  const pixel = (x: number, y: number) =>
    video.evaluate(
      (v: HTMLVideoElement, [px, py]) => {
        const c = document.createElement("canvas");
        c.width = v.videoWidth;
        c.height = v.videoHeight;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(v, 0, 0);
        return Array.from(ctx.getImageData(px, py, 1, 1).data.slice(0, 3));
      },
      [x, y],
    );
  await expect.poll(() => pixel(437, 300)).toEqual([255, 255, 255]);
  await expect(page.getByTestId("more-float-always")).toHaveCount(0);

  await page.getByTestId("toggle-more").click();
  await page.getByTestId("more-float").click();
  await expect.poll(() => page.evaluate(() => (document.pictureInPictureElement as HTMLElement | null)?.dataset.testid ?? null)).toBe("float-video");
});
