import { describe, expect, it } from "vitest";
import { plans, getPlan } from "@hibur/config";
import { computeEndsAt, decideJoin } from "./limits";

describe("plan limits", () => {
  it("free plan blocks recording and transcription, pro allows them", () => {
    expect(plans.free.recording).toBe(false);
    expect(plans.free.transcription).toBe(false);
    expect(plans.pro.recording).toBe(true);
    expect(plans.pro.maxParticipants).toBeGreaterThanOrEqual(100);
  });

  it("unknown plan falls back to free", () => {
    expect(getPlan("enterprise-xyz")).toBe(plans.free);
    expect(getPlan(null)).toBe(plans.free);
  });

  it("computes the session end time from the plan duration", () => {
    const start = new Date("2026-01-01T10:00:00Z");
    const end = computeEndsAt({ ...plans.free, maxMeetingMinutes: 45 }, start);
    expect(end?.toISOString()).toBe("2026-01-01T10:45:00.000Z");
    expect(computeEndsAt(plans.pro, start)).toBeNull();
  });

  it("refuses joining a full meeting", () => {
    const limits = { ...plans.free, maxParticipants: 3 };
    expect(decideJoin({ limits, currentParticipants: 2, endsAt: null }).allowed).toBe(true);
    expect(decideJoin({ limits, currentParticipants: 3, endsAt: null })).toEqual({ allowed: false, reason: "meeting_full" });
  });

  it("refuses joining after the time limit", () => {
    const now = new Date("2026-01-01T11:00:00Z");
    const endsAt = new Date("2026-01-01T10:45:00Z");
    expect(decideJoin({ limits: plans.free, currentParticipants: 0, endsAt, now })).toEqual({
      allowed: false,
      reason: "meeting_time_over",
    });
  });
});
