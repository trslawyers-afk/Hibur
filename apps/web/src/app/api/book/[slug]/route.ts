import { NextResponse } from "next/server";
import { z } from "zod";
import { createBooking, ownerBySlug, settingsOf, slotsFor } from "@/server/booking";
import { rateLimit } from "@/server/rate-limit";

/** The free times on a booking page */
export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  if (!(await rateLimit("book-view", 60))) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const { slug } = await ctx.params;
  const owner = await ownerBySlug(slug);
  if (!owner) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const s = settingsOf(owner);
  const slots = await slotsFor(owner);
  return NextResponse.json({ slots: slots.map((d) => d.toISOString()), timezone: s.timezone, durationMinutes: s.durationMinutes });
}

const Body = z.object({
  startsAt: z.string().datetime({ offset: true }),
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(254),
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^[\d+\-() ]*$/)
    .optional(),
  note: z.string().trim().max(500).optional(),
  /** Bots fill every field; people never see this one */
  website: z.string().max(0).optional(),
});

/** A client books a time */
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  if (!(await rateLimit("book", 5))) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const { slug } = await ctx.params;
  const owner = await ownerBySlug(slug);
  if (!owner) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const d = parsed.data;
  const res = await createBooking(owner, { startsAt: new Date(d.startsAt), name: d.name, email: d.email, phone: d.phone, note: d.note });
  if ("error" in res) return NextResponse.json(res, { status: res.error === "slot_taken" ? 409 : 400 });
  return NextResponse.json({ meetingId: res.meetingId, bookingId: res.id, cancelSecret: res.cancelSecret });
}
