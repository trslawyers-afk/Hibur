import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq, ne } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { BookingSettingsSchema, SLUG_RE } from "@/lib/booking";
import { audit } from "@/server/audit";

const Body = z.object({
  slug: z.string().trim().toLowerCase().regex(SLUG_RE),
  settings: BookingSettingsSchema,
});

const RESERVED = new Set(["cancel", "admin", "api", "settings", "login", "register"]);

/** Saves the booking page (its address and when clients may book) */
export async function PUT(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const { slug, settings } = parsed.data;
  try {
    new Intl.DateTimeFormat("en", { timeZone: settings.timezone });
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  if (RESERVED.has(slug)) return NextResponse.json({ error: "slug_taken" }, { status: 409 });
  const taken = await db.query.users.findFirst({ where: and(eq(schema.users.bookingSlug, slug), ne(schema.users.id, user.id)) });
  if (taken) return NextResponse.json({ error: "slug_taken" }, { status: 409 });
  await db.update(schema.users).set({ bookingSlug: slug, bookingSettings: settings }).where(eq(schema.users.id, user.id));
  await audit("booking.settings", { userId: user.id, details: { enabled: settings.enabled } });
  return NextResponse.json({ ok: true });
}
