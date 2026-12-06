"use client";

import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";

export function LanguageSwitcher() {
  const t = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const next = locale === "he" ? "en" : "he";
  return (
    <button
      type="button"
      className="rounded-md border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100"
      onClick={() => router.replace(pathname, { locale: next })}
      aria-label={t("language")}
    >
      {t("switchTo")}
    </button>
  );
}
