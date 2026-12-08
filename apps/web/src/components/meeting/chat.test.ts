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

describe("chat files", async () => {
  const { fileBlob, formatBytes, isPreviewableImage, safeFileName } = await import("./chat");
  it("previews only raster images", () => {
    expect(isPreviewableImage("image/png")).toBe(true);
    expect(isPreviewableImage("image/svg+xml")).toBe(false);
    expect(isPreviewableImage("text/html")).toBe(false);
  });
  it("never keeps a type the browser would open as a page", () => {
    expect(fileBlob([new Uint8Array([1])], "text/html").blob.type).toBe("application/octet-stream");
    expect(fileBlob([new Uint8Array([1])], "image/jpeg").blob.type).toBe("image/jpeg");
  });
  it("cleans names and formats sizes", () => {
    expect(safeFileName('../a<b>.pdf')).toBe(".._a_b_.pdf");
    expect(safeFileName("   ")).toBe("file");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.0 MB");
  });
});
