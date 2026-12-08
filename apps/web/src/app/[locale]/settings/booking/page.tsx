import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { Header } from "@/components/ui/Header";
import { getCurrentUser } from "@/server/session";
import { settingsOf } from "@/server/booking";
import { BookingSettingsForm } from "@/components/booking/BookingSettingsForm";
import { CalendarSync } from "@/components/booking/CalendarSync";
import { env } from "@/server/env";

export default async function BookingSettingsPage({ params }: PageProps<"/[locale]/settings/booking">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: "/login", locale });
  const t = await getTranslations("bookingSettings");
  const appUrl = env.APP_URL.replace(/\/$/, "");
  const suggested = user.email.split("@")[0].toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "me";
  return (
    <>
      <Header />
      <main className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-8">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="text-slate-600">{t("intro")}</p>
        <BookingSettingsForm appUrl={appUrl} initialSlug={user.bookingSlug ?? suggested} initial={settingsOf(user)} />
        <CalendarSync appUrl={appUrl} connected={!!user.calendarIcsUrl} feedToken={user.calendarFeedToken} />
      </main>
    </>
  );
}
