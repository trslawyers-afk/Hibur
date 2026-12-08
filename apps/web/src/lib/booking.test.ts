import { describe, expect, it } from "vitest";
import { defaultBookingSettings, freeSlots, isFreeSlot, readBookingSettings } from "./booking";
import { busyFromIcs } from "./ics-busy";

const settings = { ...defaultBookingSettings("ייעוץ"), enabled: true, minNoticeHours: 0, daysAhead: 7, bufferMinutes: 0 };
// Sunday 2027-01-03 08:00 Israel time (06:00 UTC)
const now = new Date("2027-01-03T06:00:00Z");

describe("booking slots", () => {
  it("offers the weekly hours in the owner's time zone", () => {
    const slots = freeSlots(settings, [], now);
    expect(slots[0].toISOString()).toBe("2027-01-03T07:00:00.000Z"); // 09:00 Israel
    // 09:00–17:00 in 30-minute meetings = 16 a day, Sunday–Thursday
    const sunday = slots.filter((d) => d.toISOString().startsWith("2027-01-03"));
    expect(sunday).toHaveLength(16);
    // Friday and Saturday are closed
    expect(slots.some((d) => d.toISOString().startsWith("2027-01-08"))).toBe(false);
  });

  it("skips busy times, with the buffer around them", () => {
    const busy = [{ start: new Date("2027-01-03T08:00:00Z"), end: new Date("2027-01-03T08:30:00Z") }]; // 10:00–10:30
    const free = freeSlots({ ...settings, bufferMinutes: 10 }, busy, now).map((d) => d.toISOString());
    expect(free).not.toContain("2027-01-03T08:00:00.000Z");
    expect(free).not.toContain("2027-01-03T07:30:00.000Z"); // ends 10:00, buffer needs 9:50
    expect(free).not.toContain("2027-01-03T08:30:00.000Z"); // starts 10:30, buffer needs 10:40
    expect(free).toContain("2027-01-03T07:00:00.000Z");
    expect(free).toContain("2027-01-03T09:00:00.000Z");
  });

  it("respects the notice and checks a chosen slot again", () => {
    const later = freeSlots({ ...settings, minNoticeHours: 4 }, [], now);
    expect(later[0].toISOString()).toBe("2027-01-03T10:00:00.000Z"); // 12:00 Israel
    expect(isFreeSlot(settings, [], new Date("2027-01-03T07:00:00Z"), now)).toBe(true);
    expect(isFreeSlot(settings, [], new Date("2027-01-03T07:10:00Z"), now)).toBe(false);
  });

  it("falls back to defaults for broken settings", () => {
    expect(readBookingSettings({ nonsense: true }, "x").durationMinutes).toBe(30);
  });
});

describe("busy times from an iCal calendar", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:a",
    "DTSTART;TZID=Asia/Jerusalem:20270103T100000",
    "DTEND;TZID=Asia/Jerusalem:20270103T110000",
    "SUMMARY:Court",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:b",
    "DTSTART:20270104T120000Z",
    "DURATION:PT30M",
    "RRULE:FREQ=DAILY;COUNT=3",
    "EXDATE:20270105T120000Z",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:c",
    "DTSTART;TZID=Israel Standard Time:20270106T090000",
    "DTEND;TZID=Israel Standard Time:20270106T093000",
    "TRANSP:TRANSPARENT",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:d",
    "DTSTART;VALUE=DATE:20270107",
    "DTEND;VALUE=DATE:20270108",
    "STATUS:CANCELLED",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:e",
    "DTSTART;TZID=Israel Standard Time:20270101T080000",
    "DTEND;TZID=Israel Standard Time:20270101T083000",
    "RRULE:FREQ=WEEKLY;BYDAY=FR",
    "BEGIN:VALARM",
    "TRIGGER:-PT10M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  it("reads single, repeating, free and cancelled events", () => {
    const busy = busyFromIcs(ics, now, new Date("2027-01-10T00:00:00Z")).map((b) => [b.start.toISOString(), b.end.toISOString()]);
    expect(busy).toEqual([
      ["2027-01-03T08:00:00.000Z", "2027-01-03T09:00:00.000Z"],
      ["2027-01-04T12:00:00.000Z", "2027-01-04T12:30:00.000Z"],
      ["2027-01-06T12:00:00.000Z", "2027-01-06T12:30:00.000Z"],
      ["2027-01-08T06:00:00.000Z", "2027-01-08T06:30:00.000Z"],
    ]);
  });

  it("keeps a weekly event at its local time across a clock change", () => {
    const weekly = [
      "BEGIN:VEVENT",
      "UID:w",
      "DTSTART;TZID=Asia/Jerusalem:20270318T100000",
      "DTEND;TZID=Asia/Jerusalem:20270318T110000",
      "RRULE:FREQ=WEEKLY",
      "END:VEVENT",
    ].join("\n");
    const busy = busyFromIcs(weekly, new Date("2027-03-17T00:00:00Z"), new Date("2027-04-02T00:00:00Z"));
    // Israel moves to summer time on 26 March 2027: 10:00 is 08:00 UTC before, 07:00 UTC after
    expect(busy.map((b) => b.start.toISOString())).toEqual([
      "2027-03-18T08:00:00.000Z",
      "2027-03-25T08:00:00.000Z",
      "2027-04-01T07:00:00.000Z",
    ]);
  });
});
