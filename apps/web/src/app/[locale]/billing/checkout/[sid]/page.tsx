import { and, eq } from "drizzle-orm";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { plans, type PlanId } from "@hibur/config";
import { redirect } from "@/i18n/navigation";
import { getCurrentUser } from "@/server/session";
import { db, schema } from "@/server/db";
import { MockPayButton } from "@/components/ui/BillingButtons";

/** MOCK checkout page (test mode). A real provider would host its own payment page. */
export default async function MockCheckoutPage({ params }: PageProps<"/[locale]/billing/checkout/[sid]">) {
  const { locale, sid } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: "/login", locale });
  const t = await getTranslations("billing");
  const s = /^[0-9a-f-]{36}$/.test(sid)
    ? await db.query.paymentSessions.findFirst({
        where: and(eq(schema.paymentSessions.id, sid), eq(schema.paymentSessions.userId, user.id), eq(schema.paymentSessions.status, "open")),
      })
    : null;
  if (!s) return redirect({ href: "/settings/billing", locale });
  const plan = plans[s.plan as PlanId];
  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-100 p-4">
      <div className="card w-full max-w-sm">
        <p className="mb-4 rounded bg-amber-100 p-2 text-center text-sm font-bold text-amber-900">{t("mockBanner")}</p>
        <h1 className="text-xl font-bold">{t("checkoutTitle")}</h1>
        <p className="mt-1 text-slate-600">
          Pro · ₪{plan.priceMonthlyIls} / {t("month")}
        </p>
        <div className="mt-4 flex flex-col gap-2 opacity-60">
          <input className="input" value="4242 4242 4242 4242" readOnly dir="ltr" aria-label="card" />
          <div className="flex gap-2">
            <input className="input" value="12/30" readOnly dir="ltr" aria-label="exp" />
            <input className="input" value="123" readOnly dir="ltr" aria-label="cvc" />
          </div>
        </div>
        <div className="mt-4">
          <MockPayButton sessionId={s.id} label={t("payTest")} doneUrl={locale === "he" ? "/settings/billing" : `/${locale}/settings/billing`} />
        </div>
      </div>
    </main>
  );
}
