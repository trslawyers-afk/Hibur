import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { cancelBooking } from "@/server/booking";

/** The owner cancels a booked meeting (the client is told by email) */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = await db.query.bookings.findFirst({ where: and(eq(schema.bookings.id, id), eq(schema.bookings.ownerId, user.id)) });
  if (!b) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await cancelBooking(b, "owner");
  return NextResponse.json({ ok: true });
}
