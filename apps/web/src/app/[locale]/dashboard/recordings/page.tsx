import { desc, eq } from "drizzle-orm";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { redirect, Link } from "@/i18n/navigation";
import { Header } from "@/components/ui/Header";
import { getCurrentUser } from "@/server/session";
import { db, schema } from "@/server/db";
import { DeleteRecordingButton } from "@/components/ui/DeleteRecordingButton";

export default async function RecordingsPage({ params }: PageProps<"/[locale]/dashboard/recordings">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: "/login", locale });
  const t = await getTranslations("recordings");
  const format = await getFormatter();
  // Only the owner's recordings — never anyone else's
  const rows = await db
    .select({
      id: schema.recordings.id,
      status: schema.recordings.status,
      startedAt: schema.recordings.startedAt,
      durationSeconds: schema.recordings.durationSeconds,
      sizeBytes: schema.recordings.sizeBytes,
      title: schema.meetings.title,
    })
    .from(schema.recordings)
    .innerJoin(schema.meetings, eq(schema.meetings.id, schema.recordings.meetingId))
    .where(eq(schema.recordings.ownerId, user.id))
    .orderBy(desc(schema.recordings.startedAt));

  return (
    <>
      <Header />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <Link href="/dashboard" className="text-brand underline">
            {t("back")}
          </Link>
        </div>
        {user.plan !== "pro" && (
          <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            {t("proOnly")}{" "}
            <Link href="/pricing" className="underline">
              {t("upgrade")}
            </Link>
          </p>
        )}
        <ul className="mt-6 flex flex-col gap-3" data-testid="recording-list">
          {rows.length === 0 && <li className="text-slate-500">{t("empty")}</li>}
          {rows.map((r) => (
            <li key={r.id} className="card flex flex-col gap-3 p-4" data-testid="recording-row" data-status={r.status}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold">{r.title}</div>
                  <div className="text-xs text-slate-500">
                    {format.dateTime(r.startedAt, { dateStyle: "medium", timeStyle: "short" })}
                    {r.durationSeconds != null && ` · ${Math.floor(r.durationSeconds / 60)}:${String(r.durationSeconds % 60).padStart(2, "0")}`}
                    {r.sizeBytes != null && ` · ${(r.sizeBytes / 1024 / 1024).toFixed(1)} MB`}
                    {" · "}
                    {t(`status.${r.status}`)}
                  </div>
                </div>
                <div className="flex gap-2">
                  {r.status === "ready" && (
                    <a className="btn-secondary" href={`/api/recordings/${r.id}?download=1`} data-testid="download-recording">
                      {t("download")}
                    </a>
                  )}
                  <DeleteRecordingButton id={r.id} label={t("delete")} confirmText={t("deleteConfirm")} />
                </div>
              </div>
              {r.status === "ready" && (
                <video controls preload="metadata" className="max-h-72 w-full rounded-lg bg-black" src={`/api/recordings/${r.id}`} />
              )}
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
