/** Personal branding (logo + color) rules, shared by the server and the settings form. */

export const MAX_LOGO_CHARS = 280_000; // ~200KB image as base64

export interface Branding {
  color: string | null;
  logo: string | null;
}

/** Relative luminance (0 = black, 1 = white) of "#rrggbb" */
export function luminance(hex: string): number {
  const n = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = n.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export type ColorProblem = "format" | "too_light";

/** White text sits on the brand color, so very light colors are refused */
export function checkBrandColor(color: string): ColorProblem | null {
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return "format";
  // Contrast with white of at least 3:1 (large text / buttons, WCAG)
  if (1.05 / (luminance(color) + 0.05) < 3) return "too_light";
  return null;
}

/** Only raster images: an SVG logo could carry scripts */
export function isValidLogo(logo: string): boolean {
  return logo.length <= MAX_LOGO_CHARS && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(logo);
}
