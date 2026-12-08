import { NextResponse } from "next/server";
import { z } from "zod";
import { cancelBooking, getBookingForClient } from "@/server/booking";
import { rateLimit } from "@/server/rate-limit";

const Body = z.object({ id: z.string().uuid(), s: z.string().min(10).max(100) });

/** The client cancels with the secret link from their confirmation email */
export async function POST(req: Request) {
  if (!(await rateLimit("book-cancel", 10))) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const b = await getBookingForClient(parsed.data.id, parsed.data.s);
  if (!b) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (b.startsAt.getTime() < Date.now()) return NextResponse.json({ error: "past" }, { status: 409 });
  await cancelBooking(b, "client");
  return NextResponse.json({ ok: true });
}
