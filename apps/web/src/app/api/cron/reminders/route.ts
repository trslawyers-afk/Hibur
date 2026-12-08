import { NextResponse } from "next/server";
import { sendBookingReminders } from "@/server/booking";

/**
 * Reminder emails for booked meetings (Vercel Cron, see vercel.json; Docker runs it on a timer).
 * The free Vercel plan runs crons once a day, so this one also covers the whole next day.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const sent = await sendBookingReminders(new Date(), { dayWindowHours: 30 });
  return NextResponse.json({ ok: true, sent });
}
