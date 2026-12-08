import { and, eq, isNotNull } from "drizzle-orm";
import { product } from "@hibur/config";
import { db, schema } from "@/server/db";
import { meetingLink } from "@/server/invites";
import { buildCalendarFeed, type IcsEvent, type Recurrence } from "@/lib/schedule";
import { formatMeetingId } from "@/lib/ids";

/**
 * My meetings as a calendar that Google Calendar / Outlook subscribe to ("From URL").
 * The address is secret (a random token); replacing it in settings stops the old one.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const token = (await ctx.params).token.replace(/\.ics$/, "");
  if (token.length < 20) return new Response("not found", { status: 404 });
  const user = await db.query.users.findFirst({ where: eq(schema.users.calendarFeedToken, token) });
  if (!user) return new Response("not found", { status: 404 });

  const meetings = await db.query.meetings.findMany({
    where: and(eq(schema.meetings.ownerId, user.id), isNotNull(schema.meetings.scheduledAt)),
  });
  const bookings = await db.query.bookings.findMany({
    where: and(eq(schema.bookings.ownerId, user.id), eq(schema.bookings.status, "booked")),
  });
  const byMeeting = new Map(bookings.map((b) => [b.meetingId, b]));
  const events: IcsEvent[] = meetings.map((m) => {
    const b = byMeeting.get(m.id);
    const link = meetingLink(m);
    const lines = [`${product.nameHe}`, `קישור / Join: ${link}`, `קוד / Code: ${formatMeetingId(m.id)}`];
    if (b) lines.push(`לקוח/ה: ${b.clientName} <${b.clientEmail}>`, b.clientPhone ? `טלפון: ${b.clientPhone}` : "", b.note ? `הערה: ${b.note}` : "");
    return {
      uid: b ? `booking-${b.id}@hibur` : `${m.id}@hibur`,
      title: m.title,
      description: lines.filter(Boolean).join("\n"),
      url: link,
      start: m.scheduledAt!,
      durationMinutes: m.durationMinutes,
      timeZone: m.timezone,
      recurrence: m.recurrence as Recurrence,
      recurrenceCount: m.recurrenceCount,
      alarms: [10],
    };
  });
  return new Response(buildCalendarFeed(`${product.nameHe} – ${user.name}`, events), {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "private, max-age=300",
      "x-robots-tag": "noindex",
    },
  });
}
