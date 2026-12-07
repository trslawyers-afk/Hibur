import { describe, expect, it } from "vitest";
import { isOwnerEmail } from "./owners";

describe("isOwnerEmail", () => {
  it("matches the comma-separated list, ignoring case and spaces", () => {
    const list = " Me@Example.com , other@example.com";
    expect(isOwnerEmail("me@example.com", list)).toBe(true);
    expect(isOwnerEmail("OTHER@example.com ", list)).toBe(true);
    expect(isOwnerEmail("someone@example.com", list)).toBe(false);
    expect(isOwnerEmail("me@example.com", "")).toBe(false);
  });
});
