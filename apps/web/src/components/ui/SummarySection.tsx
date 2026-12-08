import { getTranslations } from "next-intl/server";
import type { MeetingSummary } from "@/server/db/schema";

/** A meeting summary (recording transcripts and caption notes) */
export async function SummarySection({ summary: s, emptyText }: { summary: MeetingSummary | null; emptyText: string }) {
  const t = await getTranslations("transcript");
  const list = (title: string, items: string[]) =>
    items.length > 0 && (
      <div>
        <h3 className="font-semibold">{title}</h3>
        <ul className="mt-1 list-disc ps-6">
          {items.map((k, i) => (
            <li key={i}>{k}</li>
          ))}
        </ul>
      </div>
    );
  return (
    <section className="card mt-6 p-5" data-testid="summary">
      <h2 className="text-lg font-bold">{t("summary")}</h2>
      {s ? (
        <div className="mt-3 flex flex-col gap-4">
          {s.summary && <p className="leading-relaxed">{s.summary}</p>}
          {list(t("keyPoints"), s.key_points)}
          {list(t("decisions"), s.decisions)}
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
        <p className="mt-2 text-slate-500">{emptyText}</p>
      )}
    </section>
  );
}
