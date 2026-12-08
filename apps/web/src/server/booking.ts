import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, gte, isNotNull, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { product } from "@hibur/config";
import { db, schema } from "@/server/db";
import type { Booking, Meeting, User } from "@/server/db/schema";
import { createMeeting } from "@/server/meetings";
import { meetingLink } from "@/server/invites";
import { email } from "@/server/providers/email";
import { audit } from "@/server/audit";
import { env } from "@/server/env";
import { buildIcs, occurrences, type Recurrence } from "@/lib/schedule";
import { freeSlots, isFreeSlot, readBookingSettings, type BookingSettings, type Busy } from "@/lib/booking";
import { busyFromIcs } from "@/lib/ics-busy";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const appUrl = () => env.APP_URL.replace(/\/$/, "");

export function settingsOf(user: User): BookingSettings {
  return readBookingSettings(user.bookingSettings, user.name);
}

export async function ownerBySlug(slug: string): Promise<User | null> {
  const u = await db.query.users.findFirst({ where: eq(schema.users.bookingSlug, slug.toLowerCase()) });
  return u && settingsOf(u).enabled ? u : null;
}

// ---------------------------------------------------------------- the owner's own calendar

/** Only public https addresses (never this server's own network) */
export function safeCalendarUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim().replace(/^webcal:/i, "https:"));
    if (u.protocol !== "https:") return null;
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^[\d.]+$/.test(h) || h.includes(":")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

const calendarCache = new Map<string, { at: number; text: string }>();

/** The owner's calendar file, cached for a few minutes (at most 3 MB) */
async function fetchCalendar(url: string): Promise<string> {
  const hit = calendarCache.get(url);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.text;
  const res = await fetch(url, { signal: AbortSignal.timeout(8_000), redirect: "follow", headers: { accept: "text/calendar" } });
  if (!res.ok) throw new Error(`calendar ${res.status}`);
  const text = await res.text();
  if (text.length > 3_000_000 || !text.includes("BEGIN:VCALENDAR")) throw new Error("not a calendar");
  calendarCache.set(url, { at: Date.now(), text });
  return text;
}

/** Checks a calendar address the owner pasted: how many busy times it has in the next 30 days */
export async function testCalendar(url: string, tz: string): Promise<number> {
  calendarCache.delete(url);
  const text = await fetchCalendar(url);
  return busyFromIcs(text, new Date(), new Date(Date.now() + 30 * 86_400_000), tz).length;
}

/** Everything that makes the owner busy: their meetings here, booked clients and their own calendar */
export async function busyTimes(owner: User, from: Date, to: Date): Promise<Busy[]> {
  const s = settingsOf(owner);
  const busy: Busy[] = [];
  const booked = await db.query.bookings.findMany({
    where: and(eq(schema.bookings.ownerId, owner.id), eq(schema.bookings.status, "booked"), gte(schema.bookings.startsAt, new Date(from.getTime() - 86_400_000))),
  });
  for (const b of booked) busy.push({ start: b.startsAt, end: new Date(b.startsAt.getTime() + b.durationMinutes * 60_000) });

  const meetings = await db.query.meetings.findMany({
    where: and(eq(schema.meetings.ownerId, owner.id), isNotNull(schema.meetings.scheduledAt)),
  });
  const bookedMeetings = new Set(booked.map((b) => b.meetingId));
  for (const m of meetings) {
    if (bookedMeetings.has(m.id)) continue;
    for (const start of occurrences(m.scheduledAt!, m.recurrence as Recurrence, m.recurrenceCount, m.timezone, 400)) {
      const end = new Date(start.getTime() + m.durationMinutes * 60_000);
      if (end > from && start < to) busy.push({ start, end });
    }
  }

  if (owner.calendarIcsUrl) {
    try {
      busy.push(...busyFromIcs(await fetchCalendar(owner.calendarIcsUrl), from, to, s.timezone));
    } catch (e) {
      // The page still works; times from the outside calendar are just not excluded
      console.warn("owner calendar unavailable", (e as Error).message);
    }
  }
  return busy;
}

export async function slotsFor(owner: User, now = new Date()): Promise<Date[]> {
  const s = settingsOf(owner);
  return freeSlots(s, await busyTimes(owner, now, new Date(now.getTime() + (s.daysAhead + 1) * 86_400_000)), now);
}

// ---------------------------------------------------------------- emails

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function whenText(d: Date, tz: string) {
  return new Intl.DateTimeFormat("he-IL", { dateStyle: "full", timeStyle: "short", timeZone: tz }).format(d);
}

function button(href: string, label: string) {
  return `<a href="${href}" style="display:inline-block;background:${product.brandColor};color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${esc(label)}</a>`;
}

function bookingIcs(b: Booking, m: Meeting, owner: User, cancelled = false) {
  const link = meetingLink(m);
  return buildIcs({
    uid: `booking-${b.id}@hibur`,
    title: m.title,
    description: `${product.nameHe}\nקישור לפגישה / Join: ${link}`,
    url: link,
    start: b.startsAt,
    durationMinutes: b.durationMinutes,
    timeZone: m.timezone,
    recurrence: "none",
    recurrenceCount: null,
    organizerName: owner.name,
    method: cancelled ? "CANCEL" : "REQUEST",
    // Calendar reminders a day and an hour before (they work even without our reminder emails)
    alarms: [1440, 60],
    cancelled,
  });
}

async function sendSafe(msg: Parameters<ReturnType<typeof email>["send"]>[0]) {
  try {
    await email().send(msg);
  } catch (e) {
    console.error("booking email failed", e);
  }
}

// ---------------------------------------------------------------- booking

export type BookError = "not_found" | "slot_taken" | "invalid";

export async function createBooking(
  owner: User,
  input: { startsAt: Date; name: string; email: string; phone?: string; note?: string },
  now = new Date(),
): Promise<{ id: string; meetingId: string; cancelSecret: string } | { error: BookError }> {
  const s = settingsOf(owner);
  if (!s.enabled) return { error: "not_found" };

  // One booking at a time per owner, so two clients can't take the same time
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"booking:" + owner.id}))`);
    const busy = await busyTimes(owner, now, new Date(now.getTime() + (s.daysAhead + 1) * 86_400_000));
    if (!isFreeSlot(s, busy, input.startsAt, now)) return { error: "slot_taken" as const };

    const meeting = await createMeeting(owner, {
      title: `${s.title} – ${input.name}`,
      waitingRoom: s.waitingRoom,
      e2ee: s.e2ee,
      scheduledAt: input.startsAt,
      durationMinutes: s.durationMinutes,
      timezone: s.timezone,
    });
    const cancelSecret = randomBytes(24).toString("base64url");
    const [b] = await tx
      .insert(schema.bookings)
      .values({
        ownerId: owner.id,
        meetingId: meeting.id,
        clientName: input.name,
        clientEmail: input.email.toLowerCase(),
        clientPhone: input.phone || null,
        note: input.note || null,
        startsAt: input.startsAt,
        durationMinutes: s.durationMinutes,
        cancelHash: sha256(cancelSecret),
      })
      .returning();
    await audit("booking.create", { userId: owner.id, meetingId: meeting.id, details: { bookingId: b.id } });

    const link = meetingLink(meeting);
    const cancelUrl = `${appUrl()}/book/cancel/${b.id}?s=${cancelSecret}`;
    const when = whenText(b.startsAt, s.timezone);
    const ics = bookingIcs(b, meeting, owner);
    const attach = [{ filename: "meeting.ics", content: ics, contentType: "text/calendar; method=REQUEST; charset=utf-8" }];
    await sendSafe({
      to: b.clientEmail,
      subject: `הפגישה נקבעה: ${s.title} – ${when}`,
      text: [`שלום ${input.name},`, `נקבעה לך פגישה עם ${owner.name}: ${s.title}`, `מועד: ${when}`, `להצטרפות: ${link}`, `לביטול: ${cancelUrl}`].join("\n"),
      html: `<div dir="rtl" style="font-family:Arial,sans-serif"><p>שלום ${esc(input.name)},</p>
<p>נקבעה לך פגישה עם <b>${esc(owner.name)}</b>: <b>${esc(s.title)}</b></p><p>מועד: <b>${esc(when)}</b></p>
<p>${button(link, "הצטרפות לפגישה")}</p><p style="color:#666">${link}</p>
<p style="color:#666">אפשר להוסיף את הפגישה ליומן מהקובץ המצורף. צריך לבטל? <a href="${cancelUrl}">ביטול הפגישה</a></p></div>`,
      attachments: attach,
    });
    await sendSafe({
      to: owner.email,
      subject: `פגישה חדשה נקבעה: ${input.name} – ${when}`,
      text: [
        `${input.name} קבע/ה פגישה: ${s.title}`,
        `מועד: ${when}`,
        `מייל: ${b.clientEmail}`,
        b.clientPhone ? `טלפון: ${b.clientPhone}` : "",
        b.note ? `הערה: ${b.note}` : "",
        `קישור לפגישה: ${link}`,
      ]
        .filter(Boolean)
        .join("\n"),
      html: `<div dir="rtl" style="font-family:Arial,sans-serif"><p><b>${esc(input.name)}</b> קבע/ה פגישה: ${esc(s.title)}</p>
<p>מועד: <b>${esc(when)}</b></p><p>מייל: ${esc(b.clientEmail)}${b.clientPhone ? `<br>טלפון: ${esc(b.clientPhone)}` : ""}</p>
${b.note ? `<p>הערה: ${esc(b.note)}</p>` : ""}<p>${button(link, "לפגישה")}</p></div>`,
      attachments: attach,
    });
    return { id: b.id, meetingId: meeting.id, cancelSecret };
  });
}

export async function getBookingForClient(id: string, secret: string) {
  const b = await db.query.bookings.findFirst({ where: eq(schema.bookings.id, id) });
  if (!b || b.cancelHash !== sha256(secret)) return null;
  return b;
}

/** Cancels a booking (by the client with their link, or by the owner) and tells the other side */
export async function cancelBooking(b: Booking, by: "client" | "owner"): Promise<void> {
  if (b.status === "cancelled") return;
  await db.update(schema.bookings).set({ status: "cancelled" }).where(eq(schema.bookings.id, b.id));
  const owner = await db.query.users.findFirst({ where: eq(schema.users.id, b.ownerId) });
  const meeting = await db.query.meetings.findFirst({ where: eq(schema.meetings.id, b.meetingId) });
  if (!owner || !meeting) return;
  // The meeting no longer blocks the owner's time
  await db.update(schema.meetings).set({ scheduledAt: null }).where(eq(schema.meetings.id, meeting.id));
  await audit("booking.cancel", { userId: owner.id, meetingId: meeting.id, details: { bookingId: b.id, by } });
  const when = whenText(b.startsAt, meeting.timezone);
  const ics = bookingIcs(b, meeting, owner, true);
  const attach = [{ filename: "cancel.ics", content: ics, contentType: "text/calendar; method=CANCEL; charset=utf-8" }];
  const bookAgain = owner.bookingSlug ? `${appUrl()}/book/${owner.bookingSlug}` : null;
  await sendSafe({
    to: b.clientEmail,
    subject: `הפגישה בוטלה: ${when}`,
    text: [`הפגישה עם ${owner.name} ב-${when} בוטלה.`, bookAgain ? `לקביעת מועד אחר: ${bookAgain}` : ""].filter(Boolean).join("\n"),
    html: `<div dir="rtl" style="font-family:Arial,sans-serif"><p>הפגישה עם <b>${esc(owner.name)}</b> ב-<b>${esc(when)}</b> בוטלה.</p>
${bookAgain ? `<p>${button(bookAgain, "קביעת מועד אחר")}</p>` : ""}</div>`,
    attachments: attach,
  });
  await sendSafe({
    to: owner.email,
    subject: `פגישה בוטלה: ${b.clientName} – ${when}`,
    text: `${by === "client" ? `${b.clientName} ביטל/ה` : "ביטלת"} את הפגישה ב-${when}.`,
    attachments: attach,
  });
}

export async function upcomingBookings(ownerId: string, now = new Date()) {
  return db.query.bookings.findMany({
    where: and(eq(schema.bookings.ownerId, ownerId), eq(schema.bookings.status, "booked"), gt(schema.bookings.startsAt, new Date(now.getTime() - 3600_000))),
    orderBy: (b, { asc }) => [asc(b.startsAt)],
    limit: 50,
  });
}

// ---------------------------------------------------------------- reminders

async function remind(b: Booking, kind: "day" | "hour") {
  const meeting = await db.query.meetings.findFirst({ where: eq(schema.meetings.id, b.meetingId) });
  const owner = await db.query.users.findFirst({ where: eq(schema.users.id, b.ownerId) });
  if (!meeting || !owner) return;
  const link = meetingLink(meeting);
  const when = whenText(b.startsAt, meeting.timezone);
  const lead = kind === "hour" ? "הפגישה מתחילה בקרוב" : "תזכורת לפגישה";
  await sendSafe({
    to: b.clientEmail,
    subject: `${lead}: ${when}`,
    text: [`${lead} עם ${owner.name}`, `מועד: ${when}`, `להצטרפות: ${link}`].join("\n"),
    html: `<div dir="rtl" style="font-family:Arial,sans-serif"><p>${lead} עם <b>${esc(owner.name)}</b></p>
<p>מועד: <b>${esc(when)}</b></p><p>${button(link, "הצטרפות לפגישה")}</p><p style="color:#666">${link}</p></div>`,
  });
}

/**
 * Reminder emails to clients: about a day before, and an hour before.
 * Docker runs this every few minutes; Vercel's free plan runs it once a day (the day-before
 * reminder), and the calendar invitation's own alarms remind an hour before.
 */
export async function sendBookingReminders(now = new Date(), opts: { dayWindowHours?: number } = {}) {
  let sent = 0;
  const dayWindow = (opts.dayWindowHours ?? 26) * 3600_000;
  const dayDue = await db.query.bookings.findMany({
    where: and(
      eq(schema.bookings.status, "booked"),
      isNull(schema.bookings.reminderDaySentAt),
      gt(schema.bookings.startsAt, new Date(now.getTime() + 2 * 3600_000)),
      lte(schema.bookings.startsAt, new Date(now.getTime() + dayWindow)),
      // Booked just now? The confirmation is enough
      lt(schema.bookings.createdAt, new Date(now.getTime() - 3600_000)),
    ),
  });
  for (const b of dayDue) {
    await db.update(schema.bookings).set({ reminderDaySentAt: now }).where(eq(schema.bookings.id, b.id));
    await remind(b, "day");
    sent++;
  }
  const hourDue = await db.query.bookings.findMany({
    where: and(
      eq(schema.bookings.status, "booked"),
      isNull(schema.bookings.reminderHourSentAt),
      gt(schema.bookings.startsAt, now),
      lte(schema.bookings.startsAt, new Date(now.getTime() + 75 * 60_000)),
      ne(schema.bookings.clientEmail, ""),
      lt(schema.bookings.createdAt, new Date(now.getTime() - 15 * 60_000)),
    ),
  });
  for (const b of hourDue) {
    await db.update(schema.bookings).set({ reminderHourSentAt: now }).where(eq(schema.bookings.id, b.id));
    await remind(b, "hour");
    sent++;
  }
  return sent;
}
