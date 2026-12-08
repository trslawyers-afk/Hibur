import { getTranslations, setRequestLocale } from "next-intl/server";
import { plans } from "@hibur/config";
import { Header } from "@/components/ui/Header";
import { getCurrentUser } from "@/server/session";
import { UpgradeButton } from "@/components/ui/BillingButtons";
import { Link } from "@/i18n/navigation";

export default async function PricingPage({ params }: PageProps<"/[locale]/pricing">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("pricing");
  const user = await getCurrentUser();
  const rows = (["free", "pro"] as const).map((id) => ({ id, ...plans[id] }));
  return (
    <>
      <Header />
      <main className="mx-auto max-w-4xl px-4 py-12">
        <h1 className="text-center text-3xl font-bold">{t("title")}</h1>
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          {rows.map((p) => (
            <div key={p.id} className={`card flex flex-col gap-4 ${p.id === "pro" ? "border-2 border-brand" : ""}`}>
              <h2 className="text-xl font-bold">{t(`name.${p.id}`)}</h2>
              <p className="text-3xl font-bold">
                {p.priceMonthlyIls === 0 ? t("free") : `₪${p.priceMonthlyIls}`}
                {p.priceMonthlyIls > 0 && <span className="text-base font-normal text-slate-500"> / {t("month")}</span>}
              </p>
              <ul className="flex flex-col gap-2 text-sm">
                <li>✓ {t("participants", { n: p.maxParticipants })}</li>
                <li>✓ {p.maxMeetingMinutes ? t("minutes", { n: p.maxMeetingMinutes }) : t("unlimitedTime")}</li>
                <li>✓ {t("screenChat")}</li>
                <li>✓ {t("interactive")}</li>
                <li className={p.recording ? "" : "text-slate-400 line-through"}>{p.recording ? "✓" : "✗"} {t("recording")}</li>
                <li className={p.transcription ? "" : "text-slate-400 line-through"}>
                  {p.transcription ? "✓" : "✗"} {t("transcription")}
                </li>
                <li className={p.branding ? "" : "text-slate-400 line-through"}>
                  {p.branding ? "✓" : "✗"} {t("branding")}
                </li>
              </ul>
              <div className="mt-auto">
                {p.id === "pro" ? (
                  user ? (
                    user.plan === "pro" ? (
                      <Link href="/settings/billing" className="btn-secondary w-full">
                        {t("current")}
                      </Link>
                    ) : (
                      <UpgradeButton label={t("upgrade")} />
                    )
                  ) : (
                    <Link href="/register" className="btn-primary w-full">
                      {t("upgrade")}
                    </Link>
                  )
                ) : (
                  <Link href={user ? "/dashboard" : "/register"} className="btn-secondary w-full">
                    {user?.plan === "free" ? t("current") : t("start")}
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      </main>
    </>
  );
}
