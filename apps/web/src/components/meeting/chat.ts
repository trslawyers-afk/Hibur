export const CHAT_TOPIC = "hibur.chat";
/** Files go peer to peer through the video server and are never stored; private ones use their own topic */
export const FILE_TOPIC = "hibur.file";
export const PRIVATE_FILE_TOPIC = "hibur.file.private";
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export interface ChatFile {
  name: string;
  size: number;
  /** Local object URL of the received bytes */
  url: string;
  /** Shown inline (raster images only) */
  image: boolean;
}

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
  file?: ChatFile;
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

const PREVIEW_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** Only common raster images are previewed (never SVG or HTML, which could run code) */
export function isPreviewableImage(mime: string): boolean {
  return PREVIEW_TYPES.includes(mime.toLowerCase());
}

/** A file name that is safe to show and to save */
export function safeFileName(name: string): string {
  const clean = name.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, "_").trim().slice(0, 120);
  return clean || "file";
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Received bytes become a local download link. Anything that is not a previewable image is stored as
 * application/octet-stream so the browser downloads it instead of opening it inside the site.
 */
export function fileBlob(chunks: Uint8Array[], mime: string): { blob: Blob; image: boolean } {
  const image = isPreviewableImage(mime);
  return { blob: new Blob(chunks as BlobPart[], { type: image ? mime : "application/octet-stream" }), image };
}
