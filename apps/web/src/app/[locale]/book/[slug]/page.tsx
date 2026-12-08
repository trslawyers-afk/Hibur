import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPlan } from "@hibur/config";
import { ownerBySlug, settingsOf } from "@/server/booking";
import { BookingClient } from "@/components/booking/BookingClient";
import { Link } from "@/i18n/navigation";

export const metadata: Metadata = { robots: { index: false } };

export default async function BookingPage({ params }: PageProps<"/[locale]/book/[slug]">) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("booking");
  const owner = await ownerBySlug(slug);
  if (!owner) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-4 text-center">
        <p className="text-lg" data-testid="booking-not-found">{t("notFound")}</p>
        <Link href="/" className="btn-primary">{t("home")}</Link>
      </main>
    );
  }
  const s = settingsOf(owner);
  const branded = getPlan(owner.plan).branding;
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-6 px-4 py-8 pt-[max(2rem,env(safe-area-inset-top))]">
      <header className="flex items-center gap-4">
        {branded && owner.brandLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={owner.brandLogo} alt="" className="h-14 w-auto max-w-40 object-contain" />
        ) : null}
        <div>
          <h1 className="text-2xl font-bold" data-testid="booking-title">{s.title}</h1>
          <p className="text-slate-600">
            {owner.name} · {t("minutes", { n: s.durationMinutes })} · {t("videoMeeting")}
          </p>
        </div>
      </header>
      {s.intro && <p className="whitespace-pre-line text-slate-700">{s.intro}</p>}
      <BookingClient slug={owner.bookingSlug!} ownerTimezone={s.timezone} durationMinutes={s.durationMinutes} />
    </main>
  );
}
