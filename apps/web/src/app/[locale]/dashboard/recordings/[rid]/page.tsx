import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { redirect, Link } from "@/i18n/navigation";
import { Header } from "@/components/ui/Header";
import { getCurrentUser } from "@/server/session";
import { getOwnTranscript, latestJobs } from "@/server/transcripts";
import { limitsForPlan } from "@/lib/limits";
import { clock } from "@/lib/transcript-format";
import { AutoRefresh, DeleteTranscriptButton, TranscribeButton } from "@/components/ui/TranscriptControls";

export default async function TranscriptPage({ params }: PageProps<"/[locale]/dashboard/recordings/[rid]">) {
  const { locale, rid } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: "/login", locale });
  // Owner only — anyone else gets a 404
  const own = await getOwnTranscript(rid, user.id);
  if (!own) notFound();
  const t = await getTranslations("transcript");
  const format = await getFormatter();
  const job = (await latestJobs([rid])).get(rid);
  const running = job?.status === "queued" || job?.status === "running";
  const tr = own.transcript;
  const s = tr?.summary;
  const canTranscribe = limitsForPlan(user.plan).transcription;

  return (
    <>
      <Header />
      <AutoRefresh active={running} />
      <main className="mx-auto max-w-4xl px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold">{own.title}</h1>
            <p className="text-sm text-slate-500">{format.dateTime(own.recording.startedAt, { dateStyle: "medium", timeStyle: "short" })}</p>
          </div>
          <Link href="/dashboard/recordings" className="text-brand underline">
            {t("back")}
          </Link>
        </div>

        {own.recording.status === "ready" && (
          <video controls preload="metadata" className="mt-6 max-h-80 w-full rounded-lg bg-black" src={`/api/recordings/${rid}`} />
        )}

        {running && (
          <div className="card mt-6 p-4" data-testid="job-progress">
            <div className="flex justify-between text-sm">
              <span>{t(`stage.${job!.stage ?? "queued"}`)}</span>
              <span>{job!.progress}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded bg-slate-200">
              <div className="h-full bg-brand transition-all" style={{ width: `${job!.progress}%` }} />
            </div>
            <p className="mt-2 text-xs text-slate-500">{t("slowNote")}</p>
          </div>
        )}
        {job?.status === "failed" && !running && (
          <p className="mt-6 rounded-lg bg-red-50 p-3 text-sm text-red-800" data-testid="job-failed">
            {t("failed")}
          </p>
        )}

        {!tr && !running && (
          <div className="card mt-6 flex flex-wrap items-center justify-between gap-3 p-4">
            <span className="text-slate-600">{canTranscribe ? t("none") : t("proOnly")}</span>
            {canTranscribe && own.recording.status === "ready" ? (
              <TranscribeButton id={rid} label={t("start")} errorText={t("startFailed")} />
            ) : (
              !canTranscribe && (
                <Link href="/pricing" className="btn-primary">
                  {t("upgrade")}
                </Link>
              )
            )}
          </div>
        )}

        {tr && (
          <>
            <div className="mt-6 flex flex-wrap gap-2">
              <a className="btn-secondary" href={`/api/recordings/${rid}/transcript?format=txt`} data-testid="download-txt">
                {t("downloadTxt")}
              </a>
              <a className="btn-secondary" href={`/api/recordings/${rid}/transcript?format=vtt`}>
                {t("downloadVtt")}
              </a>
              <a className="btn-secondary" href={`/api/recordings/${rid}/transcript?format=json`}>
                JSON
              </a>
              {canTranscribe && own.recording.status === "ready" && !running && (
                <TranscribeButton id={rid} label={t("redo")} errorText={t("startFailed")} />
              )}
              <DeleteTranscriptButton id={rid} label={t("delete")} confirmText={t("deleteConfirm")} />
            </div>

            <section className="card mt-6 p-5" data-testid="summary">
              <h2 className="text-lg font-bold">{t("summary")}</h2>
              {s ? (
                <div className="mt-3 flex flex-col gap-4">
                  {s.summary && <p className="leading-relaxed">{s.summary}</p>}
                  {s.key_points.length > 0 && (
                    <div>
                      <h3 className="font-semibold">{t("keyPoints")}</h3>
                      <ul className="mt-1 list-disc ps-6">
                        {s.key_points.map((k, i) => (
                          <li key={i}>{k}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {s.decisions.length > 0 && (
                    <div>
                      <h3 className="font-semibold">{t("decisions")}</h3>
                      <ul className="mt-1 list-disc ps-6">
                        {s.decisions.map((k, i) => (
                          <li key={i}>{k}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {s.action_items.length > 0 && (
                    <div>
                      <h3 className="font-semibold">{t("actionItems")}</h3>
                      <ul className="mt-1 flex flex-col gap-1" data-testid="action-items">
                        {s.action_items.map((a, i) => (
                          <li key={i} className="flex flex-wrap gap-x-3 rounded bg-slate-50 px-3 py-2">
                            <span>☐ {a.task}</span>
                            {a.owner && (
                              <span className="text-sm text-slate-600">
                                {t("owner")}: {a.owner}
                              </span>
                            )}
                            {a.due && (
                              <span className="text-sm text-slate-600">
                                {t("due")}: {a.due}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <p className="text-xs text-slate-400">{t("aiNote")}</p>
                </div>
              ) : (
                <p className="mt-2 text-slate-500">{running ? t("summaryPending") : t("noSummary")}</p>
              )}
            </section>

            <section className="card mt-6 p-5">
              <h2 className="text-lg font-bold">{t("transcript")}</h2>
              <ol className="mt-3 flex flex-col gap-1" data-testid="segments">
                {tr.segments.map((seg, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="shrink-0 font-mono text-xs leading-6 text-slate-400" dir="ltr">
                      {clock(seg.start)}
                    </span>
                    <span>{seg.text}</span>
                  </li>
                ))}
              </ol>
            </section>
          </>
        )}
      </main>
    </>
  );
}
