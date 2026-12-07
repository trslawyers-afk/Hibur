import { getTranslations, setRequestLocale } from "next-intl/server";
import { privacy } from "@hibur/config";
import { redirect, Link } from "@/i18n/navigation";
import { Header } from "@/components/ui/Header";
import { getCurrentUser } from "@/server/session";
import { DeleteAccountForm } from "@/components/ui/DeleteAccountForm";

export default async function PrivacySettingsPage({ params }: PageProps<"/[locale]/settings/privacy">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: "/login", locale });
  const t = await getTranslations("privacySettings");
  return (
    <>
      <Header />
      <main className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-8">
        <h1 className="text-2xl font-bold">{t("title")}</h1>

        <section className="card flex flex-col gap-2">
          <h2 className="font-bold">{t("retentionTitle")}</h2>
          <p className="text-sm text-slate-600">
            {t("retention", { recordings: privacy.recordingRetentionDays ?? 0, transcripts: privacy.transcriptRetentionDays ?? 0 })}
          </p>
          <Link href="/privacy" className="text-sm text-brand underline">
            {t("policyLink")}
          </Link>
        </section>

        <section className="card flex flex-col gap-3">
          <h2 className="font-bold">{t("exportTitle")}</h2>
          <p className="text-sm text-slate-600">{t("exportText")}</p>
          <a className="btn-secondary self-start" href="/api/account/export" data-testid="export-data">
            {t("exportButton")}
          </a>
        </section>

        <section className="card flex flex-col gap-3 border-red-200">
          <h2 className="font-bold text-red-800">{t("deleteTitle")}</h2>
          <p className="text-sm text-slate-600">{t("deleteText")}</p>
          <DeleteAccountForm />
        </section>
      </main>
    </>
  );
}
