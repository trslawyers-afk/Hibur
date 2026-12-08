/**
 * Scheduling helpers: time-zone aware recurrence and iCalendar (.ics, RFC 5545) generation.
 * Pure functions (no DB) so they are fully unit-tested.
 */

export type Recurrence = "none" | "daily" | "weekly" | "monthly";

interface Wall {
  y: number;
  m: number; // 1-12
  d: number;
  hh: number;
  mm: number;
}

/** Wall-clock time of an instant in a time zone */
export function toWall(date: Date, timeZone: string): Wall {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { y: get("year"), m: get("month"), d: get("day"), hh: get("hour"), mm: get("minute") };
}

/** Instant for a wall-clock time in a time zone (handles DST) */
export function fromWall(w: Wall, timeZone: string): Date {
  let guess = Date.UTC(w.y, w.m - 1, w.d, w.hh, w.mm);
  // Two passes converge for all real-world zones
  for (let i = 0; i < 2; i++) {
    const shown = toWall(new Date(guess), timeZone);
    const shownUtc = Date.UTC(shown.y, shown.m - 1, shown.d, shown.hh, shown.mm);
    guess += Date.UTC(w.y, w.m - 1, w.d, w.hh, w.mm) - shownUtc;
  }
  return new Date(guess);
}

function addToWall(w: Wall, rec: Recurrence, n: number): Wall {
  const base = new Date(Date.UTC(w.y, w.m - 1, w.d));
  if (rec === "daily") base.setUTCDate(base.getUTCDate() + n);
  if (rec === "weekly") base.setUTCDate(base.getUTCDate() + 7 * n);
  if (rec === "monthly") {
    // Keep the day of month; months without it are skipped (same as RFC 5545 BYMONTHDAY behavior)
    base.setUTCDate(1);
    base.setUTCMonth(base.getUTCMonth() + n);
    const daysInMonth = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
    if (w.d > daysInMonth) return { ...w, y: base.getUTCFullYear(), m: base.getUTCMonth() + 1, d: -1 };
    base.setUTCDate(w.d);
  }
  return { ...w, y: base.getUTCFullYear(), m: base.getUTCMonth() + 1, d: base.getUTCDate() };
}

/** All occurrence start times (max `limit`) */
export function occurrences(start: Date, rec: Recurrence, count: number | null, timeZone: string, limit = 500): Date[] {
  if (rec === "none") return [start];
  const w = toWall(start, timeZone);
  const out: Date[] = [];
  const total = Math.min(count ?? limit, limit);
  for (let n = 0; out.length < total && n < total * 2; n++) {
    const next = addToWall(w, rec, n);
    if (next.d === -1) continue;
    out.push(fromWall(next, timeZone));
  }
  return out;
}

/** Next occurrence that has not ended yet, or null */
export function nextOccurrence(
  start: Date,
  rec: Recurrence,
  count: number | null,
  timeZone: string,
  durationMinutes: number,
  now = new Date(),
): Date | null {
  return occurrences(start, rec, count, timeZone).find((d) => d.getTime() + durationMinutes * 60_000 > now.getTime()) ?? null;
}

// ---------------------------------------------------------------- iCalendar

function icsEscape(s: string) {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Lines longer than 75 octets must be folded (RFC 5545 §3.1) without splitting UTF-8 characters */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  let curBytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    const max = out.length === 0 ? 75 : 74; // continuation lines start with a space
    if (curBytes + b > max) {
      out.push(cur);
      cur = "";
      curBytes = 0;
    }
    cur += ch;
    curBytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

function utcStamp(d: Date) {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function localStamp(d: Date, timeZone: string) {
  const w = toWall(d, timeZone);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${w.y}${p(w.m)}${p(w.d)}T${p(w.hh)}${p(w.mm)}00`;
}

export interface IcsEvent {
  uid: string;
  title: string;
  description: string;
  url: string;
  start: Date;
  durationMinutes: number;
  timeZone: string;
  recurrence: Recurrence;
  recurrenceCount: number | null;
  organizerName?: string;
  method?: "PUBLISH" | "REQUEST" | "CANCEL";
  /** Reminders, in minutes before the start (default: 10 minutes) */
  alarms?: number[];
  /** The meeting was cancelled: calendars that have it remove it */
  cancelled?: boolean;
}

function alarmTrigger(min: number) {
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  return `-P${d ? `${d}D` : ""}${h || m ? `T${h ? `${h}H` : ""}${m ? `${m}M` : ""}` : ""}`;
}

/** The VEVENT lines of one meeting (unfolded) */
export function icsEventLines(ev: IcsEvent, now = new Date()): string[] {
  const rrule =
    ev.recurrence === "none"
      ? null
      : `RRULE:FREQ=${ev.recurrence.toUpperCase()}${ev.recurrenceCount ? `;COUNT=${ev.recurrenceCount}` : ""}`;
  return [
    "BEGIN:VEVENT",
    `UID:${ev.uid}`,
    `DTSTAMP:${utcStamp(now)}`,
    // Local time + TZID keeps recurring meetings at the same wall-clock time across DST changes
    `DTSTART;TZID=${ev.timeZone}:${localStamp(ev.start, ev.timeZone)}`,
    `DURATION:PT${Math.floor(ev.durationMinutes / 60)}H${ev.durationMinutes % 60}M`,
    ...(rrule ? [rrule] : []),
    `SUMMARY:${icsEscape(ev.title)}`,
    `DESCRIPTION:${icsEscape(ev.description)}`,
    `LOCATION:${icsEscape(ev.url)}`,
    `URL:${ev.url}`,
    ...(ev.organizerName ? [`ORGANIZER;CN=${icsEscape(ev.organizerName)}:mailto:no-reply@hibur.local`] : []),
    ...(ev.cancelled ? ["STATUS:CANCELLED", "SEQUENCE:1"] : []),
    ...(ev.cancelled
      ? []
      : (ev.alarms ?? [10]).flatMap((min) => [
          "BEGIN:VALARM",
          `TRIGGER:${alarmTrigger(min)}`,
          "ACTION:DISPLAY",
          `DESCRIPTION:${icsEscape(ev.title)}`,
          "END:VALARM",
        ])),
    "END:VEVENT",
  ];
}

function calendar(method: string, body: string[], extra: string[] = []) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Hibur//Meetings//HE",
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
    ...extra,
    ...body,
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

export function buildIcs(ev: IcsEvent, now = new Date()): string {
  return calendar(ev.method ?? (ev.cancelled ? "CANCEL" : "PUBLISH"), icsEventLines(ev, now));
}

/** A whole calendar (subscription feed) with many meetings */
export function buildCalendarFeed(name: string, events: IcsEvent[], now = new Date()): string {
  return calendar(
    "PUBLISH",
    events.flatMap((e) => icsEventLines(e, now)),
    [`X-WR-CALNAME:${icsEscape(name)}`, "X-PUBLISHED-TTL:PT1H", "REFRESH-INTERVAL;VALUE=DURATION:PT1H"],
  );
}
