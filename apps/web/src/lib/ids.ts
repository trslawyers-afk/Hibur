import { randomInt } from "node:crypto";

/** Lowercase letters + digits without look-alikes (0/o, 1/l/i). 31 symbols. */
export const MEETING_ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** Cryptographically random meeting id. 12 chars ≈ 59 bits of entropy → not guessable. */
export function generateMeetingId(length = 12): string {
  let out = "";
  for (let i = 0; i < length; i++) out += MEETING_ID_ALPHABET[randomInt(MEETING_ID_ALPHABET.length)];
  return out;
}

export function isValidMeetingId(id: string): boolean {
  return /^[a-z0-9]{8,32}$/.test(id) && [...id].every((c) => MEETING_ID_ALPHABET.includes(c));
}

/** Formats "abcdefghjkmn" as "abcd-efgh-jkmn" for display. */
export function formatMeetingId(id: string): string {
  return id.match(/.{1,4}/g)?.join("-") ?? id;
}

/** Accepts user input like "ABCD-efgh jkmn" or a full URL and returns the bare id. */
export function normalizeMeetingInput(input: string): string {
  const trimmed = input.trim();
  const fromUrl = trimmed.match(/\/m\/([A-Za-z0-9-]+)/);
  const raw = fromUrl ? fromUrl[1] : trimmed;
  return raw.toLowerCase().replace(/[^a-z0-9]/g, "");
}
