import { describe, expect, it } from "vitest";
import { buildIcs, foldLine, fromWall, nextOccurrence, occurrences, toWall } from "./schedule";

const TZ = "Asia/Jerusalem";

describe("time zones", () => {
  it("round-trips wall clock time in Israel (winter and summer)", () => {
    const winter = fromWall({ y: 2026, m: 1, d: 15, hh: 10, mm: 0 }, TZ);
    expect(winter.toISOString()).toBe("2026-01-15T08:00:00.000Z"); // UTC+2
    const summer = fromWall({ y: 2026, m: 7, d: 15, hh: 10, mm: 0 }, TZ);
    expect(summer.toISOString()).toBe("2026-07-15T07:00:00.000Z"); // UTC+3
    expect(toWall(summer, TZ)).toEqual({ y: 2026, m: 7, d: 15, hh: 10, mm: 0 });
  });
});

describe("recurrence", () => {
  it("weekly meetings stay at 10:00 local time across the DST change", () => {
    const start = fromWall({ y: 2026, m: 3, d: 12, hh: 10, mm: 0 }, TZ); // before DST (Israel switches late March)
    const occ = occurrences(start, "weekly", 4, TZ);
    expect(occ).toHaveLength(4);
    for (const d of occ) expect(toWall(d, TZ).hh).toBe(10);
    expect(occ[0].getUTCHours()).not.toBe(occ[3].getUTCHours());
  });

  it("monthly on the 31st skips short months", () => {
    const start = fromWall({ y: 2026, m: 1, d: 31, hh: 9, mm: 0 }, TZ);
    const months = occurrences(start, "monthly", 3, TZ).map((d) => toWall(d, TZ).m);
    expect(months).toEqual([1, 3, 5]);
  });

  it("finds the next occurrence that has not ended", () => {
    const start = new Date("2026-01-01T08:00:00Z");
    const next = nextOccurrence(start, "daily", 5, TZ, 60, new Date("2026-01-03T08:30:00Z"));
    expect(next?.toISOString()).toBe("2026-01-03T08:00:00.000Z"); // still in progress
    expect(nextOccurrence(start, "daily", 5, TZ, 60, new Date("2026-02-01T00:00:00Z"))).toBeNull();
  });
});

describe("ics", () => {
  const ics = buildIcs(
    {
      uid: "abc@hibur",
      title: "ישיבת צוות, שבועית; חשוב",
      description: "קישור לפגישה:\nhttp://localhost:3000/m/abc",
      url: "http://localhost:3000/m/abc",
      start: fromWall({ y: 2026, m: 5, d: 4, hh: 9, mm: 30 }, TZ),
      durationMinutes: 90,
      timeZone: TZ,
      recurrence: "weekly",
      recurrenceCount: 10,
    },
    new Date("2026-01-01T00:00:00Z"),
  );

  it("contains the required fields with CRLF line endings", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART;TZID=Asia/Jerusalem:20260504T093000");
    expect(ics).toContain("DURATION:PT1H30M");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;COUNT=10");
    expect(ics).toContain("UID:abc@hibur");
  });

  it("escapes commas, semicolons and newlines", () => {
    expect(ics).toContain("SUMMARY:ישיבת צוות\\, שבועית\; חשוב");
    expect(ics.replace(/\r\n /g, "")).toContain("DESCRIPTION:קישור לפגישה:\\nhttp://localhost:3000/m/abc");
  });

  it("folds long lines at 75 bytes without breaking Hebrew characters", () => {
    const folded = foldLine("DESCRIPTION:" + "א".repeat(100));
    for (const l of folded.split("\r\n")) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe("DESCRIPTION:" + "א".repeat(100));
  });
});
