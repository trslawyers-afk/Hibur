import { defineRouting } from "next-intl/routing";
import { i18n } from "@hibur/config";

export const routing = defineRouting({
  locales: [...i18n.locales],
  defaultLocale: i18n.defaultLocale,
  localePrefix: "as-needed",
  // Hebrew-first: "/" is always Hebrew, English lives under "/en" (no auto-switch by browser language)
  localeDetection: false,
});

export function isRtl(locale: string) {
  return i18n.rtlLocales.includes(locale);
}
