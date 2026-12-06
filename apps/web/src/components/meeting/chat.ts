export const CHAT_TOPIC = "hibur.chat";

export interface ChatMessage {
  id: string;
  fromIdentity: string;
  fromName: string;
  text: string;
  timestamp: number;
  /** true if I sent it */
  outgoing: boolean;
  /** For private messages: the other side of the conversation */
  privatePeer?: { identity: string; name: string };
}

export const MAX_CHAT_LENGTH = 2000;

/** Trims and limits a chat message; returns null when there is nothing to send. */
export function sanitizeChatText(text: string): string | null {
  const t = text.replace(/\s+$/g, "").replace(/^\s+/g, "");
  if (!t) return null;
  return t.slice(0, MAX_CHAT_LENGTH);
}

export interface ParticipantMetaClient {
  role: "host" | "cohost" | "participant";
}

export function parseMeta(metadata: string | undefined | null): ParticipantMetaClient {
  try {
    const m = JSON.parse(metadata ?? "");
    if (m && (m.role === "host" || m.role === "cohost" || m.role === "participant")) return { role: m.role };
  } catch {
    /* ignore */
  }
  return { role: "participant" };
}

/** Minutes left (rounded up), or null for unlimited meetings. */
export function minutesLeft(endsAt: string | null, now = Date.now()): number | null {
  if (!endsAt) return null;
  return Math.max(0, Math.ceil((new Date(endsAt).getTime() - now) / 60_000));
}
