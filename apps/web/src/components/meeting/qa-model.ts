/** Questions & answers (pure, unit-tested). Questions live only in the meeting; nothing is stored on the server. */

export interface Question {
  /** `${author}:${random}` so nobody can pass off a question as someone else's */
  id: string;
  author: string;
  name: string;
  text: string;
  at: number;
  /** Identities who voted this question up */
  votes: string[];
  answered: boolean;
}

export type QaMessage =
  | { t: "ask"; id: string; x: string; at: number }
  | { t: "vote"; id: string; on: boolean }
  | { t: "answered"; id: string; on: boolean }
  | { t: "del"; id: string }
  | { t: "req" };

export const MAX_QUESTION = 300;
export const MAX_QUESTIONS = 200;

export function cleanQuestion(text: string): string | null {
  const x = text.replace(/\s+/g, " ").trim().slice(0, MAX_QUESTION);
  return x || null;
}

export function ask(qs: Question[], author: string, name: string, msg: { id: string; x: string; at: number }): Question[] {
  const text = cleanQuestion(String(msg.x ?? ""));
  if (!text || typeof msg.id !== "string" || !msg.id.startsWith(`${author}:`) || msg.id.length > 200) return qs;
  if (qs.some((q) => q.id === msg.id)) return qs;
  const at = Number.isFinite(msg.at) ? Number(msg.at) : Date.now();
  return [...qs, { id: msg.id, author, name: String(name).slice(0, 60), text, at, votes: [], answered: false }].slice(-MAX_QUESTIONS);
}

export function voteQuestion(qs: Question[], voter: string, id: string, on: boolean): Question[] {
  return qs.map((q) => {
    if (q.id !== id) return q;
    const has = q.votes.includes(voter);
    if (on === has) return q;
    return { ...q, votes: on ? [...q.votes, voter] : q.votes.filter((v) => v !== voter) };
  });
}

export function markAnswered(qs: Question[], id: string, on: boolean): Question[] {
  return qs.map((q) => (q.id === id ? { ...q, answered: !!on } : q));
}

/** A question may be deleted by its author or by a host / co-host */
export function deleteQuestion(qs: Question[], id: string, by: string, isMod: boolean): Question[] {
  return qs.filter((q) => !(q.id === id && (isMod || q.author === by)));
}

/** Open questions first, most votes first, then oldest first; answered ones at the bottom */
export function sortQuestions(qs: Question[]): Question[] {
  return [...qs].sort((a, b) => Number(a.answered) - Number(b.answered) || b.votes.length - a.votes.length || a.at - b.at);
}

/** Validates the questions a late joiner receives */
export function parseQuestions(data: unknown): Question[] | null {
  if (!Array.isArray(data)) return null;
  let out: Question[] = [];
  for (const q of data.slice(-MAX_QUESTIONS)) {
    if (!q || typeof q !== "object" || typeof q.author !== "string") return null;
    out = ask(out, q.author, String(q.name ?? ""), { id: q.id, x: q.text, at: q.at });
    if (Array.isArray(q.votes)) for (const v of q.votes) if (typeof v === "string") out = voteQuestion(out, v, q.id, true);
    if (q.answered === true) out = markAnswered(out, q.id, true);
  }
  return out;
}
