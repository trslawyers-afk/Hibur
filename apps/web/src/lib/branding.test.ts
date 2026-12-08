import { describe, expect, it } from "vitest";
import { checkBrandColor, isValidLogo, MAX_LOGO_CHARS } from "./branding";

describe("branding", () => {
  it("accepts dark colors and refuses light or malformed ones", () => {
    expect(checkBrandColor("#0f766e")).toBeNull();
    expect(checkBrandColor("#1d4ed8")).toBeNull();
    expect(checkBrandColor("#ffff00")).toBe("too_light");
    expect(checkBrandColor("#ffffff")).toBe("too_light");
    expect(checkBrandColor("red")).toBe("format");
    expect(checkBrandColor("#12345")).toBe("format");
  });

  it("accepts small raster data URLs only", () => {
    expect(isValidLogo("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(isValidLogo("data:image/jpeg;base64,/9j/4AAQ")).toBe(true);
    expect(isValidLogo("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(isValidLogo("https://example.com/logo.png")).toBe(false);
    expect(isValidLogo("data:image/png;base64,abc<script>")).toBe(false);
    expect(isValidLogo(`data:image/png;base64,${"A".repeat(MAX_LOGO_CHARS)}`)).toBe(false);
  });
});
