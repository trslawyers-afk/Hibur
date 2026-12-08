import { devices, expect, test } from "@playwright/test";
import { createMeeting, joinMeeting, newGuest, registerHost } from "./helpers";

test("on a phone everyone is shown together, not one page per two people", async ({ page, browser }) => {
  await registerHost(page, "תומר");
  const id = await createMeeting(page);
  await joinMeeting(page, id);
  const other = await newGuest(browser);
  await joinMeeting(other, id, "Dana");

  const ctx = await browser.newContext({ ...devices["Pixel 7"], permissions: ["camera", "microphone"] });
  const phone = await ctx.newPage();
  await joinMeeting(phone, id, "מוריה");

  // Three people fit on one phone screen (2×2), with no second page and no overlapping tiles
  await expect(phone.locator(".lk-participant-tile")).toHaveCount(3);
  await expect(phone.getByTestId("gallery-pages")).toHaveCount(0);
  const boxes = await phone.locator(".lk-participant-tile").evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { l: r.left, r: r.right, t: r.top, b: r.bottom };
    }),
  );
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const [a, c] = [boxes[i], boxes[j]];
      const overlap = a.l < c.r - 1 && c.l < a.r - 1 && a.t < c.b - 1 && c.t < a.b - 1;
      expect(overlap, `tiles ${i} and ${j} overlap`).toBe(false);
    }
  await ctx.close();
});
