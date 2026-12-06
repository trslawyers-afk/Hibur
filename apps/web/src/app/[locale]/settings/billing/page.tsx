import { and, desc, eq } from "drizzle-orm";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { plans } from "@hibur/config";
import { redirect, Link } from "@/i18n/navigation";
import { Header } from "@/components/ui/Header";
import { getCurrentUser } from "@/server/session";
import { db, schema } from "@/server/db";
import { CancelButton, UpgradeButton } from "@/components/ui/BillingButtons";
import { payments } from "@/server/providers/payments";

export default async function BillingPage({ params }: PageProps<"/[locale]/settings/billing">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: "/login", locale });
  const t = await getTranslations("billing");
  const tp = await getTranslations("pricing");
  const format = await getFormatter();
  const sub = await db.query.subscriptions.findFirst({
    where: and(eq(schema.subscriptions.userId, user.id), eq(schema.subscriptions.status, "active")),
    orderBy: desc(schema.subscriptions.createdAt),
  });
  return (
    <>
      <Header />
      <main className="mx-auto max-w-2xl px-4 py-8">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        {payments().testMode && (
          <p className="mt-3 rounded-lg bg-amber-100 p-3 text-sm text-amber-900" data-testid="test-mode">
            {t("testMode")}
          </p>
        )}
        <div className="card mt-6 flex flex-col gap-3">
          <p data-testid="current-plan">
            {t("currentPlan")}: <b>{tp(`name.${user.plan === "pro" ? "pro" : "free"}`)}</b>
          </p>
          {sub?.currentPeriodEnd && (
            <p className="text-sm text-slate-600">{t("renews", { date: format.dateTime(sub.currentPeriodEnd, { dateStyle: "long" }) })}</p>
          )}
          {user.plan === "pro" ? (
            <div>
              <CancelButton label={t("cancel")} confirmText={t("cancelConfirm")} />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-sm">{t("upgradeText", { price: plans.pro.priceMonthlyIls })}</p>
              <div className="max-w-xs">
                <UpgradeButton label={tp("upgrade")} />
              </div>
              <Link href="/pricing" className="text-sm text-brand underline">
                {t("compare")}
              </Link>
            </div>
          )}
        </div>
      </main>
    </>
  );
}
