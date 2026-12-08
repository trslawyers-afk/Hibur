import { rrulestr } from "rrule";
import { fromWall, toWall } from "@/lib/schedule";
import type { Busy } from "@/lib/booking";

/**
 * Busy times from a calendar's iCal file (the "secret address in iCal format" of Google
 * Calendar, or a published Outlook calendar). Repeating events are expanded; cancelled events
 * and ones marked "free" (TRANSP:TRANSPARENT) are skipped.
 */

/** Outlook often writes Windows zone names */
const WINDOWS_ZONES: Record<string, string> = {
  "Israel Standard Time": "Asia/Jerusalem",
  "Jerusalem Standard Time": "Asia/Jerusalem",
  "GMT Standard Time": "Europe/London",
  "W. Europe Standard Time": "Europe/Berlin",
  "Central Europe Standard Time": "Europe/Budapest",
  "Romance Standard Time": "Europe/Paris",
  "Eastern Standard Time": "America/New_York",
  "Pacific Standard Time": "America/Los_Angeles",
  "Central Standard Time": "America/Chicago",
  UTC: "UTC",
};

function zone(tzid: string | undefined, fallback: string): string {
  if (!tzid) return fallback;
  const z = WINDOWS_ZONES[tzid] ?? tzid.replace(/^\/[^/]+\/[^/]+\//, ""); // "/mozilla.org/.../Asia/Jerusalem"
  try {
    new Intl.DateTimeFormat("en", { timeZone: z });
    return z;
  } catch {
    return fallback;
  }
}

interface Prop {
  params: Record<string, string>;
  value: string;
}

/** Undo line folding and split into NAME;PARAMS:VALUE */
function properties(block: string[]): Map<string, Prop[]> {
  const map = new Map<string, Prop[]>();
  for (const line of block) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const [name, ...rawParams] = line.slice(0, colon).split(";");
    const params: Record<string, string> = {};
    for (const p of rawParams) {
      const [k, v] = p.split("=");
      if (k && v) params[k.toUpperCase()] = v.replace(/^"|"$/g, "");
    }
    const key = name.toUpperCase();
    map.set(key, [...(map.get(key) ?? []), { params, value: line.slice(colon + 1) }]);
  }
  return map;
}

/** A DTSTART / DTEND / EXDATE value → instant (all-day dates start at local midnight) */
function parseTime(p: Prop, value: string, fallbackTz: string): { date: Date; allDay: boolean } | null {
  const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, hh, mm, , z] = m;
  if (!hh) return { date: fromWall({ y: +y, m: +mo, d: +d, hh: 0, mm: 0 }, zone(p.params.TZID, fallbackTz)), allDay: true };
  if (z) return { date: new Date(Date.UTC(+y, +mo - 1, +d, +hh, +mm)), allDay: false };
  return { date: fromWall({ y: +y, m: +mo, d: +d, hh: +hh, mm: +mm }, zone(p.params.TZID, fallbackTz)), allDay: false };
}

function durationMs(v: string): number {
  const m = v.match(/^-?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  const [, w, d, h, mi, s] = m.map((x) => Number(x ?? 0));
  return ((((w * 7 + d) * 24 + h) * 60 + mi) * 60 + s) * 1000;
}

export function busyFromIcs(text: string, from: Date, to: Date, fallbackTz = "Asia/Jerusalem"): Busy[] {
  const lines = text.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
  const events: string[][] = [];
  let cur: string[] | null = null;
  let depth = 0;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      cur = [];
      depth = 0;
    } else if (line === "END:VEVENT" && cur) {
      events.push(cur);
      cur = null;
    } else if (cur) {
      // Skip alarms and other nested blocks
      if (line.startsWith("BEGIN:")) depth++;
      else if (line.startsWith("END:")) depth--;
      else if (depth === 0) cur.push(line);
    }
  }

  // A changed occurrence of a repeating event (RECURRENCE-ID) replaces the original one
  const overridden = new Set<string>();
  const out: Busy[] = [];
  const parsed = events.map((e) => properties(e));
  for (const p of parsed) {
    const rid = p.get("RECURRENCE-ID")?.[0];
    const uid = p.get("UID")?.[0]?.value;
    if (rid && uid) {
      const t = parseTime(rid, rid.value, fallbackTz);
      if (t) overridden.add(`${uid}|${t.date.getTime()}`);
    }
  }

  for (const p of parsed) {
    if (p.get("STATUS")?.[0]?.value.toUpperCase() === "CANCELLED") continue;
    if (p.get("TRANSP")?.[0]?.value.toUpperCase() === "TRANSPARENT") continue;
    const ds = p.get("DTSTART")?.[0];
    if (!ds) continue;
    const start = parseTime(ds, ds.value, fallbackTz);
    if (!start) continue;
    const de = p.get("DTEND")?.[0];
    const end = de ? parseTime(de, de.value, fallbackTz) : null;
    const dur = end
      ? end.date.getTime() - start.date.getTime()
      : p.get("DURATION")
        ? durationMs(p.get("DURATION")![0].value)
        : start.allDay
          ? 86_400_000
          : 0;
    if (dur <= 0) continue;
    const uid = p.get("UID")?.[0]?.value ?? "";
    const isOverride = !!p.get("RECURRENCE-ID");

    const rule = p.get("RRULE")?.[0];
    let starts: Date[] = [start.date];
    if (rule && !isOverride) {
      try {
        const r = rrulestr(`RRULE:${rule.value}`, { dtstart: start.date });
        starts = r.between(new Date(from.getTime() - dur - 86_400_000), new Date(to.getTime() + 86_400_000), true);
        // rrule counts in UTC: keep the event at its wall-clock time across daylight-saving changes
        const tz = zone(ds.params.TZID, fallbackTz);
        if (!ds.value.endsWith("Z")) {
          const w = toWall(start.date, tz);
          starts = starts.map((d) => {
            const days = Math.round((d.getTime() - start.date.getTime()) / 86_400_000);
            const day = new Date(Date.UTC(w.y, w.m - 1, w.d + days));
            return fromWall({ y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate(), hh: w.hh, mm: w.mm }, tz);
          });
        }
      } catch {
        starts = [start.date];
      }
      const ex = new Set<number>();
      for (const e of p.get("EXDATE") ?? []) {
        for (const v of e.value.split(",")) {
          const t = parseTime(e, v, fallbackTz);
          if (t) ex.add(t.date.getTime());
        }
      }
      starts = starts.filter((d) => !ex.has(d.getTime()) && !overridden.has(`${uid}|${d.getTime()}`));
    }
    for (const s of starts) {
      const e = new Date(s.getTime() + dur);
      if (e > from && s < to) out.push({ start: s, end: e });
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}
