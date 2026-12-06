import { describe, expect, it } from "vitest";
import { MAX_CHAT_LENGTH, minutesLeft, parseMeta, sanitizeChatText } from "./chat";

describe("chat helpers", () => {
  it("trims and drops empty messages", () => {
    expect(sanitizeChatText("   ")).toBeNull();
    expect(sanitizeChatText("  שלום  ")).toBe("שלום");
    expect(sanitizeChatText("x".repeat(5000))).toHaveLength(MAX_CHAT_LENGTH);
  });

  it("parses participant roles safely", () => {
    expect(parseMeta('{"role":"host"}').role).toBe("host");
    expect(parseMeta('{"role":"admin"}').role).toBe("participant");
    expect(parseMeta("not json").role).toBe("participant");
    expect(parseMeta(undefined).role).toBe("participant");
  });

  it("computes minutes left", () => {
    const now = Date.parse("2026-01-01T10:00:00Z");
    expect(minutesLeft(null, now)).toBeNull();
    expect(minutesLeft("2026-01-01T10:04:01Z", now)).toBe(5);
    expect(minutesLeft("2026-01-01T09:00:00Z", now)).toBe(0);
  });
});
