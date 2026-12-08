import { describe, expect, it } from "vitest";
import { cleanCohostEmails, splitEmails } from "./emails";

describe("co-host emails", () => {
  it("splits on commas, semicolons and spaces", () => {
    expect(splitEmails(" a@x.com, b@y.com;c@z.com\nd@w.org ")).toEqual(["a@x.com", "b@y.com", "c@z.com", "d@w.org"]);
  });
  it("lower-cases and removes duplicates", () => {
    expect(cleanCohostEmails(["Dana@Example.com", "dana@example.com"])).toEqual(["dana@example.com"]);
  });
  it("rejects invalid addresses and long lists", () => {
    expect(cleanCohostEmails(["not-an-email"])).toBeNull();
    expect(cleanCohostEmails(Array.from({ length: 21 }, (_, i) => `u${i}@x.com`))).toBeNull();
    expect(cleanCohostEmails([])).toEqual([]);
  });
});
