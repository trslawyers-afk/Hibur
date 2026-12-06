import { describe, expect, it } from "vitest";
import he from "../../messages/he.json";
import en from "../../messages/en.json";

function keys(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) => (typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
}

describe("translations", () => {
  it("Hebrew and English have exactly the same keys", () => {
    expect(keys(he).sort()).toEqual(keys(en).sort());
  });
});
