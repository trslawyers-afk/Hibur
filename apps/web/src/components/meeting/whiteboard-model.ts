/** Shared whiteboard data (pure, unit-tested). Coordinates are 0..1 of the board, so every screen size matches. */

export interface Stroke {
  id: string;
  author: string;
  color: string;
  /** Line width in thousandths of the board width */
  width: number;
  /** Flat list x0,y0,x1,y1,... */
  points: number[];
}

export type BoardMessage =
  | { t: "seg"; id: string; c: string; w: number; p: number[] }
  | { t: "undo"; id: string }
  | { t: "clear" }
  | { t: "open" }
  | { t: "close" }
  | { t: "req" };

export const BOARD_COLORS = ["#0f172a", "#dc2626", "#2563eb", "#16a34a", "#ea580c", "#9333ea"];
export const ERASER = "#ffffff";
export const MAX_STROKES = 3000;
export const MAX_POINTS_PER_STROKE = 4000;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
export const roundCoord = (n: number) => Math.round(clamp01(n) * 1000) / 1000;

export function isValidColor(c: unknown): c is string {
  return typeof c === "string" && (BOARD_COLORS.includes(c) || c === ERASER);
}

/** Adds points to a stroke (creating it on the first segment). Returns a new list, or the same one if nothing changed. */
export function applySegment(
  strokes: Stroke[],
  author: string,
  msg: { id: string; c: string; w: number; p: number[] },
): Stroke[] {
  if (typeof msg.id !== "string" || !msg.id.startsWith(`${author}:`)) return strokes;
  if (!isValidColor(msg.c) || !Array.isArray(msg.p) || msg.p.length % 2 !== 0) return strokes;
  const pts = msg.p.filter((n) => typeof n === "number" && Number.isFinite(n)).map(roundCoord);
  if (pts.length !== msg.p.length) return strokes;
  const width = Math.min(80, Math.max(1, Math.round(Number(msg.w) || 3)));
  const i = strokes.findIndex((s) => s.id === msg.id);
  if (i < 0) {
    if (strokes.length >= MAX_STROKES) return strokes;
    return [...strokes, { id: msg.id, author, color: msg.c, width, points: pts.slice(0, MAX_POINTS_PER_STROKE) }];
  }
  const s = strokes[i];
  if (s.points.length >= MAX_POINTS_PER_STROKE) return strokes;
  const next = [...strokes];
  next[i] = { ...s, points: [...s.points, ...pts].slice(0, MAX_POINTS_PER_STROKE) };
  return next;
}

/** Only the author can undo their own stroke */
export function applyUndo(strokes: Stroke[], author: string, id: string): Stroke[] {
  const s = strokes.find((x) => x.id === id);
  if (!s || s.author !== author) return strokes;
  return strokes.filter((x) => x.id !== id);
}

/** Validates a full board received from another participant */
export function parseBoard(data: unknown): Stroke[] | null {
  if (!Array.isArray(data)) return null;
  let out: Stroke[] = [];
  for (const s of data.slice(0, MAX_STROKES)) {
    if (!s || typeof s.author !== "string") return null;
    out = applySegment(out, s.author, { id: s.id, c: s.color, w: s.width, p: s.points });
  }
  return out;
}
