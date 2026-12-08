import { describe, expect, it } from "vitest";
import { formatClock, makeTimer, parseTimer, timerView } from "./timer";

describe("timer", () => {
  it("formats clocks", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(65)).toBe("1:05");
    expect(formatClock(3723)).toBe("1:02:03");
    expect(formatClock(-5)).toBe("0:00");
  });

  it("counts down and finishes", () => {
    const t = makeTimer({ mode: "down", seconds: 90 }, 1_000)!;
    expect(timerView(t, 1_000).text).toBe("1:30");
    expect(timerView(t, 61_000)).toEqual({ text: "0:30", done: false, urgent: false });
    expect(timerView(t, 85_500).urgent).toBe(true);
    expect(timerView(t, 91_000).done).toBe(true);
  });

  it("counts up", () => {
    const t = makeTimer({ mode: "up" }, 0)!;
    expect(timerView(t, 125_000).text).toBe("2:05");
  });

  it("rejects bad input", () => {
    expect(makeTimer({ mode: "down", seconds: 0 })).toBeNull();
    expect(makeTimer({ mode: "down", seconds: 99_999 })).toBeNull();
    expect(makeTimer(null)).toBeNull();
    expect(parseTimer({ mode: "down", endsAt: "x" })).toBeNull();
    expect(parseTimer({ mode: "up", startedAt: 5 })).toEqual({ mode: "up", startedAt: 5 });
  });
});
