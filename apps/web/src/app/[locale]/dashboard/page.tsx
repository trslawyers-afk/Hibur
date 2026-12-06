import { desc, eq } from "drizzle-orm";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { Header } from "@/components/ui/Header";
import { getCurrentUser } from "@/server/session";
import { db, schema } from "@/server/db";
import { CreateMeetingForm } from "@/components/ui/CreateMeetingForm";
import { CopyLinkButton } from "@/components/ui/CopyLinkButton";
import { Link } from "@/i18n/navigation";
import { formatMeetingId } from "@/lib/ids";

export default async function DashboardPage({ params }: PageProps<"/[locale]/dashboard">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: "/login", locale });
  const t = await getTranslations("dashboard");
  const format = await getFormatter();
  const meetings = await db
    .select()
    .from(schema.meetings)
    .where(eq(schema.meetings.ownerId, user.id))
    .orderBy(desc(schema.meetings.createdAt));

  return (
    <>
      <Header />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <span className="rounded-full bg-slate-200 px-3 py-1 text-sm">
            {t("plan", { plan: user.plan === "pro" ? t("planPro") : t("planFree") })}
          </span>
        </div>
        <CreateMeetingForm defaultTitle={t("defaultTitle", { name: user.name })} />
        <ul className="mt-6 flex flex-col gap-3" data-testid="meeting-list">
          {meetings.length === 0 && <li className="text-slate-500">{t("empty")}</li>}
          {meetings.map((m) => (
            <li key={m.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <div className="font-semibold">{m.title}</div>
                <div className="text-sm text-slate-500" dir="ltr">
                  {formatMeetingId(m.id)}
                </div>
                <div className="text-xs text-slate-400">
                  {t("created", { date: format.dateTime(m.createdAt, { dateStyle: "medium", timeStyle: "short" }) })}
                  {m.passwordHash ? ` · 🔒 ${t("hasPassword")}` : ""}
                </div>
              </div>
              <div className="flex gap-2">
                <CopyLinkButton meetingId={m.id} label={t("copyLink")} />
                <Link className="btn-primary" href={`/m/${m.id}`}>
                  {t("start")}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
