import { describe, expect, it } from "vitest";
import { chunkText, cleanNoteText, formatForSummary, hasMeaningfulContent, parseSummary } from "./notes";

describe("meeting notes", () => {
  it("cleans caption lines", () => {
    expect(cleanNoteText("  שלום   לכולם \n")).toBe("שלום לכולם");
    expect(cleanNoteText("   ")).toBeNull();
    expect(cleanNoteText(5)).toBeNull();
    expect(cleanNoteText("א".repeat(900))!.length).toBe(500);
  });

  it("formats lines with times and speakers", () => {
    const text = formatForSummary([
      { t: 1_000, n: "דנה", x: "בוקר טוב" },
      { t: 76_000, n: "יוסי", x: "נתחיל" },
    ]);
    expect(text).toBe("[00:00] דנה: בוקר טוב\n[01:15] יוסי: נתחיל");
  });

  it("skips near-empty meetings", () => {
    expect(hasMeaningfulContent([{ t: 0, n: "a", x: "שלום" }])).toBe(false);
    expect(hasMeaningfulContent([{ t: 0, n: "a", x: "מילה ".repeat(25) }])).toBe(true);
  });

  it("chunks long text on line boundaries", () => {
    const chunks = chunkText("aaaa\nbbbb\ncccc\n", 10);
    expect(chunks).toEqual(["aaaa\nbbbb\n", "cccc\n"]);
    expect(chunkText("x".repeat(25), 10)).toHaveLength(3);
  });

  it("parses model output tolerantly", () => {
    const s = parseSummary(
      'Sure!\n```json\n{"summary":"סיכום","key_points":["א",""],"decisions":"x","action_items":["לשלוח מייל",{"task":"t","owner":"null","due":"מחר"}]}\n```',
    );
    expect(s).toEqual({
      summary: "סיכום",
      key_points: ["א"],
      decisions: [],
      action_items: [
        { task: "לשלוח מייל", owner: null, due: null },
        { task: "t", owner: null, due: "מחר" },
      ],
    });
  });
});
