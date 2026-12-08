export const MAX_COHOST_EMAILS = 20;
const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

/** "a@x.com, b@y.com; c@z.com" → ["a@x.com", "b@y.com", "c@z.com"] */
export function splitEmails(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Lower case, valid, unique, at most MAX_COHOST_EMAILS; null if any address is not valid */
export function cleanCohostEmails(list: string[]): string[] | null {
  return cleanEmails(list, MAX_COHOST_EMAILS);
}

/** Lower case, valid, unique, at most `max`; null if any address is not valid or there are too many */
export function cleanEmails(list: string[], max: number): string[] | null {
  const out: string[] = [];
  for (const raw of list) {
    const e = raw.trim().toLowerCase();
    if (!e) continue;
    if (e.length > 254 || !EMAIL.test(e)) return null;
    if (!out.includes(e)) out.push(e);
  }
  return out.length > max ? null : out;
}
