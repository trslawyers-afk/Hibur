import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { redirect, Link } from "@/i18n/navigation";
import { Header } from "@/components/ui/Header";
import { getCurrentUser } from "@/server/session";
import { getOwnNotes } from "@/server/notes";
import { summarizerConfigured } from "@/server/summarize";
import { clock } from "@/lib/transcript-format";
import { linesToSegments } from "@/lib/notes";
import { SummarySection } from "@/components/ui/SummarySection";
import { AutoRefresh } from "@/components/ui/TranscriptControls";
import { DeleteNotesButton, SummarizeNotesButton } from "@/components/ui/NotesControls";

export default async function NotesPage({ params }: PageProps<"/[locale]/dashboard/notes/[nid]">) {
  const { locale, nid } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: "/login", locale });
  // Owner only: anyone else gets a 404
  const n = await getOwnNotes(nid, user.id);
  if (!n) notFound();
  const t = await getTranslations("notes");
  const tt = await getTranslations("transcript");
  const format = await getFormatter();
  const canSummarize = summarizerConfigured();
  const segments = linesToSegments(n.lines);
  const empty =
    n.status === "collecting" ? t("collecting") : n.status === "summarizing" ? tt("summaryPending") : canSummarize ? t("noSummary") : t("noSummarizer");

  return (
    <>
      <Header />
      <AutoRefresh active={n.status === "collecting" || n.status === "summarizing"} seconds={10} />
      <main className="mx-auto max-w-4xl px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold">{n.title}</h1>
            <p className="text-sm text-slate-500">{format.dateTime(n.createdAt, { dateStyle: "medium", timeStyle: "short" })}</p>
          </div>
          <Link href="/dashboard/notes" className="text-brand underline">
            {t("backToList")}
          </Link>
        </div>

        {n.status === "failed" && (
          <p className="mt-6 rounded-lg bg-red-50 p-3 text-sm text-red-800" data-testid="notes-failed">
            {t("failed")}
          </p>
        )}

        <div className="mt-6 flex flex-wrap gap-2">
          <a className="btn-secondary" href={`/api/notes/${n.id}?format=txt`} data-testid="notes-download">
            {tt("downloadTxt")}
          </a>
          <a className="btn-secondary" href={`/api/notes/${n.id}?format=json`}>
            JSON
          </a>
          {(n.status === "collecting" || (canSummarize && n.status !== "summarizing")) && (
            <SummarizeNotesButton id={n.id} label={n.status === "collecting" ? t("finishNow") : t("resummarize")} errorText={tt("startFailed")} />
          )}
          <DeleteNotesButton id={n.id} label={t("delete")} confirmText={t("deleteConfirm")} />
        </div>

        <SummarySection summary={n.summary} emptyText={empty} />

        <section className="card mt-6 p-5">
          <h2 className="text-lg font-bold">{tt("transcript")}</h2>
          {segments.length === 0 ? (
            <p className="mt-2 text-slate-500">{t("noLines")}</p>
          ) : (
            <ol className="mt-3 flex flex-col gap-1" data-testid="notes-lines">
              {segments.map((seg, i) => (
                <li key={i} className="flex gap-3">
                  <span className="shrink-0 font-mono text-xs leading-6 text-slate-400" dir="ltr">
                    {clock(seg.start)}
                  </span>
                  <span dir="auto">{seg.text}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </main>
    </>
  );
}
