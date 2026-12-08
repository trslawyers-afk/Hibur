import type { MeetingSummary, NoteLine, TranscriptSegment } from "@/server/db/schema";
import { clock } from "./transcript-format";

/** Limits for meeting notes made from live captions */
export const MAX_NOTE_LINE = 500;
export const MAX_NOTE_LINES = 6000;

export function cleanNoteText(x: unknown): string | null {
  if (typeof x !== "string") return null;
  const t = x.replace(/\s+/g, " ").trim().slice(0, MAX_NOTE_LINE);
  return t || null;
}

/** Caption lines as transcript segments (seconds from the first line), "name: text" */
export function linesToSegments(lines: NoteLine[]): TranscriptSegment[] {
  if (!lines.length) return [];
  const t0 = lines[0].t;
  return lines.map((l) => ({ start: (l.t - t0) / 1000, end: (l.t - t0) / 1000, text: `${l.n}: ${l.x}` }));
}

/** The text the summary model reads: "[05:12] Dana: ..." */
export function formatForSummary(lines: NoteLine[]): string {
  return linesToSegments(lines)
    .map((s) => `[${clock(s.start)}] ${s.text}`)
    .join("\n");
}

const WORD = /[\p{L}]+/gu;

/** Do not ask a model to summarize (and possibly invent) a meeting with almost no speech */
export function hasMeaningfulContent(lines: NoteLine[], minWords = 20): boolean {
  let n = 0;
  for (const l of lines) n += l.x.match(WORD)?.length ?? 0;
  return n >= minWords;
}

/** Splits on line boundaries into chunks of at most maxChars */
export function chunkText(text: string, maxChars: number): string[] {
  const chunks: string[] = [];
  let cur = "";
  for (let line of text.split(/(?<=\n)/)) {
    while (line.length > maxChars) {
      if (cur) chunks.push(cur), (cur = "");
      chunks.push(line.slice(0, maxChars));
      line = line.slice(maxChars);
    }
    if (cur.length + line.length > maxChars && cur) chunks.push(cur), (cur = "");
    cur += line;
  }
  if (cur.trim()) chunks.push(cur);
  return chunks;
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const strList = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const nullish = (v: unknown) => {
  const s = str(v);
  return s && !["null", "none"].includes(s.toLowerCase()) ? s : null;
};

/** Tolerant parsing of the model's JSON (models sometimes wrap it in ``` or add text) */
export function parseSummary(raw: string): MeetingSummary {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/);
  if (fence) text = fence[1];
  else if (!text.startsWith("{")) {
    const a = text.indexOf("{");
    const b = text.lastIndexOf("}");
    if (a !== -1 && b > a) text = text.slice(a, b + 1);
  }
  const data = JSON.parse(text) as Record<string, unknown>;
  const items: MeetingSummary["action_items"] = [];
  for (let it of Array.isArray(data.action_items) ? data.action_items : []) {
    if (typeof it === "string") it = { task: it };
    if (!it || typeof it !== "object" || !str((it as Record<string, unknown>).task)) continue;
    const o = it as Record<string, unknown>;
    items.push({ task: str(o.task), owner: nullish(o.owner), due: nullish(o.due) });
  }
  return {
    summary: str(data.summary),
    key_points: strList(data.key_points),
    decisions: strList(data.decisions),
    action_items: items,
  };
}

export function summaryPrompt(language: string): string {
  const lang = language === "en" ? "English" : "Hebrew (עברית)";
  return (
    "You summarize meetings from live captions made by speech recognition (they may contain recognition errors). " +
    "Each line starts with the time and the speaker's name. Be faithful: never invent facts, names, dates or tasks " +
    `that are not in the captions. Write everything in ${lang}. Answer with one JSON object with these keys:\n` +
    '- "summary": 2–5 sentences on what the meeting was about and its outcome.\n' +
    '- "key_points": the main points discussed (max 10, short strings).\n' +
    '- "decisions": decisions that were made (may be empty).\n' +
    '- "action_items": tasks someone committed to, as objects {"task", "owner", "due"}; owner = the person\'s name ' +
    "if known, else null; due = the deadline as said, else null. Empty list if there are none."
  );
}
