import { getTranslations, setRequestLocale } from "next-intl/server";
import { privacy, product } from "@hibur/config";
import { Header } from "@/components/ui/Header";

/**
 * Privacy policy TEMPLATE. Must be reviewed and completed by a lawyer before going live
 * (Israeli Privacy Protection Law incl. Amendment 13, and GDPR for EU users).
 */
export default async function PrivacyPolicyPage({ params }: PageProps<"/[locale]/privacy">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("privacyPolicy");
  const name = locale === "he" ? product.nameHe : product.name;
  const sections = ["collect", "use", "recordings", "ai", "sharing", "retention", "rights", "security", "contact"] as const;
  return (
    <>
      <Header />
      <main className="mx-auto max-w-3xl px-4 py-8">
        <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900" data-testid="policy-template">
          {t("templateNotice")}
        </p>
        <h1 className="mt-6 text-2xl font-bold">{t("title", { name })}</h1>
        {sections.map((s) => (
          <section key={s} className="mt-6">
            <h2 className="text-lg font-bold">{t(`${s}.title`)}</h2>
            <p className="mt-2 leading-relaxed text-slate-700">
              {t(`${s}.text`, {
                name,
                email: product.supportEmail,
                recordingDays: privacy.recordingRetentionDays ?? 0,
                transcriptDays: privacy.transcriptRetentionDays ?? 0,
              })}
            </p>
          </section>
        ))}
      </main>
    </>
  );
}
