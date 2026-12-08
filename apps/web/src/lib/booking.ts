import { z } from "zod";
import { fromWall, toWall } from "@/lib/schedule";

/**
 * Booking page: clients pick a free time from the owner's weekly hours.
 * Pure functions (no DB), unit-tested in booking.test.ts.
 */

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const window = z.object({ from: time, to: time }).refine((w) => w.from < w.to, "from must be before to");

export const BookingSettingsSchema = z.object({
  enabled: z.boolean(),
  /** Shown on the page and used as the meeting's title */
  title: z.string().trim().min(1).max(80),
  intro: z.string().trim().max(500).default(""),
  durationMinutes: z.number().int().min(10).max(240),
  /** Free time kept before and after every meeting */
  bufferMinutes: z.number().int().min(0).max(120),
  /** How long before the meeting a client may still book */
  minNoticeHours: z.number().int().min(0).max(24 * 14),
  /** How far ahead clients may book */
  daysAhead: z.number().int().min(1).max(90),
  timezone: z.string().max(64),
  /** Weekly hours: day of week (0 = Sunday) → time windows */
  weekly: z.record(z.enum(["0", "1", "2", "3", "4", "5", "6"]), z.array(window).max(3)),
  /** Booked meetings are end-to-end encrypted / start in the waiting room */
  e2ee: z.boolean(),
  waitingRoom: z.boolean(),
});

export type BookingSettings = z.infer<typeof BookingSettingsSchema>;

/** Sunday to Thursday, 09:00–17:00, 30-minute meetings */
export function defaultBookingSettings(title: string): BookingSettings {
  const day = [{ from: "09:00", to: "17:00" }];
  return {
    enabled: false,
    title,
    intro: "",
    durationMinutes: 30,
    bufferMinutes: 10,
    minNoticeHours: 12,
    daysAhead: 30,
    timezone: "Asia/Jerusalem",
    weekly: { "0": day, "1": day, "2": day, "3": day, "4": day, "5": [], "6": [] },
    e2ee: false,
    waitingRoom: true,
  };
}

export function readBookingSettings(raw: unknown, fallbackTitle: string): BookingSettings {
  const parsed = BookingSettingsSchema.safeParse(raw);
  return parsed.success ? parsed.data : defaultBookingSettings(fallbackTitle);
}

export interface Busy {
  start: Date;
  end: Date;
}

const hm = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return { hh: h, mm: m };
};

/** Every free start time, from now (plus the notice) until daysAhead days ahead */
export function freeSlots(s: BookingSettings, busy: Busy[], now = new Date()): Date[] {
  const step = s.durationMinutes * 60_000;
  const pad = s.bufferMinutes * 60_000;
  const earliest = now.getTime() + s.minNoticeHours * 3600_000;
  const sorted = [...busy].sort((a, b) => a.start.getTime() - b.start.getTime());
  const clashes = (start: number, end: number) =>
    sorted.some((b) => b.start.getTime() - pad < end && b.end.getTime() + pad > start);

  const today = toWall(now, s.timezone);
  const out: Date[] = [];
  for (let i = 0; i <= s.daysAhead; i++) {
    const day = new Date(Date.UTC(today.y, today.m - 1, today.d + i));
    const wall = { y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate() };
    for (const w of s.weekly[String(day.getUTCDay()) as keyof BookingSettings["weekly"]] ?? []) {
      const from = fromWall({ ...wall, ...hm(w.from) }, s.timezone).getTime();
      const to = fromWall({ ...wall, ...hm(w.to) }, s.timezone).getTime();
      for (let t = from; t + step <= to; t += step) {
        if (t < earliest || t > now.getTime() + s.daysAhead * 86_400_000) continue;
        if (!clashes(t, t + step)) out.push(new Date(t));
      }
    }
  }
  return out;
}

/** Is this exact start time one of the free slots? (checked again when booking) */
export function isFreeSlot(s: BookingSettings, busy: Busy[], start: Date, now = new Date()): boolean {
  return freeSlots(s, busy, now).some((d) => d.getTime() === start.getTime());
}

/** Booking page address: lower-case letters, digits and dashes */
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
