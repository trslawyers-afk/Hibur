import type { MeetingSummary, TranscriptSegment } from "@/server/db/schema";

/** 75.4 → "01:15" ; 3725 → "1:02:05" */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** WebVTT timestamp: 00:01:15.400 */
export function vttTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(r).padStart(3, "0")}`;
}

export function toVtt(segments: TranscriptSegment[]): string {
  const cues = segments
    .filter((s) => s.text.trim())
    .map((s, i) => `${i + 1}\n${vttTime(s.start)} --> ${vttTime(Math.max(s.end, s.start + 0.5))}\n${s.text.trim().replace(/-->/g, "→")}`);
  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}

export interface TxtLabels {
  summary: string;
  keyPoints: string;
  decisions: string;
  actionItems: string;
  owner: string;
  due: string;
  transcript: string;
}

export function toTxt(title: string, segments: TranscriptSegment[], summary: MeetingSummary | null, l: TxtLabels): string {
  const out: string[] = [title, "=".repeat(Math.min(60, Math.max(3, title.length))), ""];
  if (summary) {
    if (summary.summary) out.push(`${l.summary}:`, summary.summary, "");
    const list = (label: string, items: string[]) => {
      if (!items.length) return;
      out.push(`${label}:`, ...items.map((x) => `- ${x}`), "");
    };
    list(l.keyPoints, summary.key_points);
    list(l.decisions, summary.decisions);
    list(
      l.actionItems,
      summary.action_items.map((a) => [a.task, a.owner && `${l.owner}: ${a.owner}`, a.due && `${l.due}: ${a.due}`].filter(Boolean).join(" · ")),
    );
  }
  out.push(`${l.transcript}:`);
  for (const s of segments) if (s.text.trim()) out.push(`[${clock(s.start)}] ${s.text.trim()}`);
  return out.join("\n") + "\n";
}
