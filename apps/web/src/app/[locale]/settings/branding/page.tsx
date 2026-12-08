import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPlan, product } from "@hibur/config";
import { redirect, Link } from "@/i18n/navigation";
import { Header } from "@/components/ui/Header";
import { getCurrentUser } from "@/server/session";
import { BrandingForm } from "@/components/ui/BrandingForm";

export default async function BrandingSettingsPage({ params }: PageProps<"/[locale]/settings/branding">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: "/login", locale });
  const t = await getTranslations("branding");
  const allowed = getPlan(user.plan).branding;
  return (
    <>
      <Header />
      <main className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-8">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="text-slate-600">{t("intro")}</p>
        {allowed ? (
          <BrandingForm initialColor={user.brandColor ?? product.brandColor} initialLogo={user.brandLogo} defaultColor={product.brandColor} />
        ) : (
          <section className="card flex flex-col gap-3" data-testid="branding-upgrade">
            <p>{t("proOnly")}</p>
            <Link href="/pricing" className="btn-primary self-start">
              {t("upgrade")}
            </Link>
          </section>
        )}
      </main>
    </>
  );
}
