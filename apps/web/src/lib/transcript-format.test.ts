import { describe, expect, it } from "vitest";
import { clock, toTxt, toVtt, vttTime } from "./transcript-format";

describe("transcript formats", () => {
  it("formats clock and vtt times", () => {
    expect(clock(75.4)).toBe("01:15");
    expect(clock(3725)).toBe("1:02:05");
    expect(vttTime(75.4)).toBe("00:01:15.400");
  });

  it("builds valid WebVTT and skips empty segments", () => {
    const vtt = toVtt([
      { start: 0, end: 1.6, text: " שלום לכולם " },
      { start: 1.6, end: 2, text: "  " },
      { start: 2, end: 2, text: "a --> b" },
    ]);
    expect(vtt.startsWith("WEBVTT\n\n1\n00:00:00.000 --> 00:00:01.600\nשלום לכולם")).toBe(true);
    expect(vtt).toContain("2\n00:00:02.000 --> 00:00:02.500\na → b");
    expect(vtt).not.toContain("3\n");
  });

  it("builds a text export with summary and timestamps", () => {
    const txt = toTxt(
      "ישיבת צוות",
      [{ start: 61, end: 63, text: "נתחיל" }],
      { summary: "סיכום קצר", key_points: ["נקודה"], decisions: [], action_items: [{ task: "לשלוח דוח", owner: "דנה", due: null }] },
      { summary: "סיכום", keyPoints: "עיקרי הדברים", decisions: "החלטות", actionItems: "משימות", owner: "אחראי", due: "עד", transcript: "תמלול" },
    );
    expect(txt).toContain("סיכום:\nסיכום קצר");
    expect(txt).toContain("- לשלוח דוח · אחראי: דנה");
    expect(txt).not.toContain("החלטות:");
    expect(txt).toContain("[01:01] נתחיל");
  });
});
