/** In-meeting polls (pure, unit-tested). Polls live only in the meeting; nothing is stored on the server. */

export interface Poll {
  id: string;
  question: string;
  options: string[];
  open: boolean;
  /** identity -> chosen option index (one vote each; can be changed while open) */
  votes: Record<string, number>;
}

export type PollMessage =
  | { t: "start"; id: string; q: string; o: string[] }
  | { t: "vote"; id: string; o: number }
  | { t: "end"; id: string }
  | { t: "req" }
  | { t: "state"; polls: Poll[] };

export const MAX_OPTIONS = 6;
export const MAX_POLLS = 20;

export function cleanPollInput(question: string, options: string[]): { q: string; o: string[] } | null {
  const q = question.trim().slice(0, 200);
  const o = options.map((x) => x.trim().slice(0, 80)).filter(Boolean).slice(0, MAX_OPTIONS);
  if (!q || o.length < 2) return null;
  return { q, o };
}

export function startPoll(polls: Poll[], msg: { id: string; q: string; o: string[] }): Poll[] {
  const clean = cleanPollInput(String(msg.q ?? ""), Array.isArray(msg.o) ? msg.o.map(String) : []);
  if (!clean || typeof msg.id !== "string" || polls.some((p) => p.id === msg.id)) return polls;
  return [...polls, { id: msg.id, question: clean.q, options: clean.o, open: true, votes: {} }].slice(-MAX_POLLS);
}

export function vote(polls: Poll[], voter: string, id: string, option: number): Poll[] {
  return polls.map((p) =>
    p.id === id && p.open && Number.isInteger(option) && option >= 0 && option < p.options.length
      ? { ...p, votes: { ...p.votes, [voter]: option } }
      : p,
  );
}

export function endPoll(polls: Poll[], id: string): Poll[] {
  return polls.map((p) => (p.id === id ? { ...p, open: false } : p));
}

export function tally(p: Poll): { counts: number[]; total: number } {
  const counts = p.options.map(() => 0);
  for (const v of Object.values(p.votes)) if (v >= 0 && v < counts.length) counts[v]++;
  return { counts, total: counts.reduce((a, b) => a + b, 0) };
}

/** Validates the polls a late joiner receives */
export function parsePolls(data: unknown): Poll[] | null {
  if (!Array.isArray(data)) return null;
  let out: Poll[] = [];
  for (const p of data.slice(-MAX_POLLS)) {
    if (!p || typeof p !== "object") return null;
    out = startPoll(out, { id: p.id, q: p.question, o: p.options });
    const created = out.find((x) => x.id === p.id);
    if (!created) continue;
    if (p.votes && typeof p.votes === "object") {
      for (const [voter, o] of Object.entries(p.votes as Record<string, unknown>)) out = vote(out, voter, p.id, Number(o));
    }
    if (p.open === false) out = endPoll(out, p.id);
  }
  return out;
}
