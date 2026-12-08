import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { safeCalendarUrl, settingsOf, testCalendar } from "@/server/booking";
import { rateLimit } from "@/server/rate-limit";
import { audit } from "@/server/audit";

const Body = z.discriminatedUnion("action", [
  /** Connect (or disconnect, with an empty url) my own calendar's secret iCal address */
  z.object({ action: z.literal("connect"), url: z.string().max(2000) }),
  /** Make (or replace) the secret address of my meetings feed */
  z.object({ action: z.literal("feed") }),
  z.object({ action: z.literal("feed_off") }),
]);

export async function POST(req: Request) {
  if (!(await rateLimit("calendar", 10))) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const a = parsed.data;
  if (a.action === "connect") {
    if (!a.url.trim()) {
      await db.update(schema.users).set({ calendarIcsUrl: null }).where(eq(schema.users.id, user.id));
      return NextResponse.json({ ok: true, connected: false });
    }
    const url = safeCalendarUrl(a.url);
    if (!url) return NextResponse.json({ error: "bad_url" }, { status: 400 });
    let events: number;
    try {
      events = await testCalendar(url, settingsOf(user).timezone);
    } catch {
      return NextResponse.json({ error: "unreachable" }, { status: 422 });
    }
    await db.update(schema.users).set({ calendarIcsUrl: url }).where(eq(schema.users.id, user.id));
    await audit("calendar.connect", { userId: user.id });
    return NextResponse.json({ ok: true, connected: true, events });
  }
  if (a.action === "feed_off") {
    await db.update(schema.users).set({ calendarFeedToken: null }).where(eq(schema.users.id, user.id));
    return NextResponse.json({ ok: true });
  }
  const token = randomBytes(24).toString("base64url");
  await db.update(schema.users).set({ calendarFeedToken: token }).where(eq(schema.users.id, user.id));
  await audit("calendar.feed", { userId: user.id });
  return NextResponse.json({ ok: true, token });
}
