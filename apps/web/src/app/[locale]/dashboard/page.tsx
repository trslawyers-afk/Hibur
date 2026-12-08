import { desc, eq } from "drizzle-orm";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { Header } from "@/components/ui/Header";
import { getCurrentUser } from "@/server/session";
import { db, schema } from "@/server/db";
import { CreateMeetingForm } from "@/components/ui/CreateMeetingForm";
import { MeetingActions } from "@/components/ui/MeetingActions";
import { nextOccurrence, type Recurrence } from "@/lib/schedule";
import { Link } from "@/i18n/navigation";
import { formatMeetingId } from "@/lib/ids";
import { upcomingBookings } from "@/server/booking";
import { CancelBookingButton } from "@/components/booking/CancelBookingButton";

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

  const bookings = await upcomingBookings(user.id);
  return (
    <>
      <Header />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Link
              href="/settings/booking"
              className="whitespace-nowrap rounded-full border border-slate-300 bg-white px-3 py-1 text-brand hover:bg-slate-100"
              data-testid="nav-booking"
            >
              {t("booking")}
            </Link>
            <Link href="/dashboard/recordings" className="whitespace-nowrap rounded-full border border-slate-300 bg-white px-3 py-1 text-brand hover:bg-slate-100">
              {t("recordings")}
            </Link>
            <Link
              href="/dashboard/notes"
              className="whitespace-nowrap rounded-full border border-slate-300 bg-white px-3 py-1 text-brand hover:bg-slate-100"
              data-testid="nav-notes"
            >
              {t("notes")}
            </Link>
            <Link href="/settings/billing" className="whitespace-nowrap rounded-full bg-slate-200 px-3 py-1" data-testid="plan-badge">
              {t("plan", { plan: user.plan === "pro" ? t("planPro") : t("planFree") })}
            </Link>
          </div>
        </div>
        <CreateMeetingForm defaultTitle={t("defaultTitle", { name: user.name })} />
        {bookings.length > 0 && (
          <section className="mt-6" data-testid="bookings">
            <h2 className="mb-2 text-lg font-semibold">{t("bookedTitle")}</h2>
            <ul className="flex flex-col gap-2">
              {bookings.map((b) => (
                <li key={b.id} className="card flex flex-wrap items-center justify-between gap-3 p-3" data-testid="booking-row">
                  <div className="text-sm">
                    <div className="font-semibold">
                      📅 {format.dateTime(b.startsAt, { dateStyle: "full", timeStyle: "short", timeZone: "Asia/Jerusalem" })}
                    </div>
                    <div>
                      {b.clientName} · <span dir="ltr">{b.clientEmail}</span>
                      {b.clientPhone ? (
                        <>
                          {" · "}
                          <span dir="ltr">{b.clientPhone}</span>
                        </>
                      ) : null}
                    </div>
                    {b.note && <div className="text-slate-500">{b.note}</div>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Link className="btn-primary" href={`/m/${b.meetingId}`}>
                      {t("start")}
                    </Link>
                    <CancelBookingButton id={b.id} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        <ul className="mt-6 flex flex-col gap-3" data-testid="meeting-list">
          {meetings.length === 0 && <li className="text-slate-500">{t("empty")}</li>}
          {meetings.map((m) => (
            <li key={m.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <div className="font-semibold">{m.title}</div>
                <div className="text-sm text-slate-500" dir="ltr">
                  {formatMeetingId(m.id)}
                </div>
                <div className="text-xs text-slate-500" data-testid="meeting-when">
                  {m.scheduledAt
                    ? (() => {
                        const next = nextOccurrence(m.scheduledAt, m.recurrence as Recurrence, m.recurrenceCount, m.timezone, m.durationMinutes);
                        const when = next
                          ? format.dateTime(next, { dateStyle: "full", timeStyle: "short", timeZone: m.timezone })
                          : t("pastMeeting");
                        return `📅 ${when}${m.recurrence !== "none" ? ` · 🔁 ${t(`every.${m.recurrence}`)}` : ""}`;
                      })()
                    : t("created", { date: format.dateTime(m.createdAt, { dateStyle: "medium", timeStyle: "short" }) })}
                  {m.passwordHash ? ` · 🔒 ${t("hasPassword")}` : ""}
                  {m.waitingRoom ? ` · 🚪 ${t("waitingRoom")}` : ""}
                  {m.e2ee ? ` · 🔐 ${t("e2ee")}` : ""}
                </div>
              </div>
              <div className="flex flex-col items-end gap-2">
                <Link className="btn-primary" href={`/m/${m.id}`}>
                  {t("start")}
                </Link>
                <MeetingActions meetingId={m.id} cohostEmails={m.cohostEmails} />
              </div>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
