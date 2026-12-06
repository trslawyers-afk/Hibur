import { describe, expect, it } from "vitest";
import { formatMeetingId, generateMeetingId, isValidMeetingId, normalizeMeetingInput, MEETING_ID_ALPHABET } from "./ids";

describe("meeting ids", () => {
  it("generates ids of the requested length from the safe alphabet", () => {
    const id = generateMeetingId(12);
    expect(id).toHaveLength(12);
    for (const c of id) expect(MEETING_ID_ALPHABET).toContain(c);
    expect(isValidMeetingId(id)).toBe(true);
  });

  it("is practically unique (no collisions in 20k ids)", () => {
    const set = new Set(Array.from({ length: 20_000 }, () => generateMeetingId(12)));
    expect(set.size).toBe(20_000);
  });

  it("has enough entropy to be unguessable (>= 56 bits)", () => {
    expect(12 * Math.log2(MEETING_ID_ALPHABET.length)).toBeGreaterThanOrEqual(56);
  });

  it("rejects malformed ids", () => {
    expect(isValidMeetingId("../etc")).toBe(false);
    expect(isValidMeetingId("short")).toBe(false);
    expect(isValidMeetingId("abcdefghijkl")).toBe(false); // contains i and l (not in alphabet)
  });

  it("normalizes user input and links", () => {
    expect(normalizeMeetingInput(" ABCD-efgh-jkmn ")).toBe("abcdefghjkmn");
    expect(normalizeMeetingInput("http://localhost:3000/en/m/abcd-efgh-jkmn")).toBe("abcdefghjkmn");
    expect(formatMeetingId("abcdefghjkmn")).toBe("abcd-efgh-jkmn");
  });
});
