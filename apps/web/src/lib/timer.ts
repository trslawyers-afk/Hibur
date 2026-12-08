/** A timer everyone in the room sees: a countdown or a stopwatch. Times are server-set epoch milliseconds. */
export type TimerState = { mode: "down"; endsAt: number; seconds: number } | { mode: "up"; startedAt: number };

export const MAX_TIMER_SECONDS = 4 * 3600;

/** What the user asked for (validated on the server) */
export type TimerRequest = { mode: "down"; seconds: number } | { mode: "up" } | null;

export function makeTimer(req: TimerRequest, now = Date.now()): TimerState | null {
  if (!req) return null;
  if (req.mode === "up") return { mode: "up", startedAt: now };
  const seconds = Math.round(req.seconds);
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > MAX_TIMER_SECONDS) return null;
  return { mode: "down", endsAt: now + seconds * 1000, seconds };
}

/** "4:05" or "1:02:03" */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

export function timerView(t: TimerState, now = Date.now()): { text: string; done: boolean; urgent: boolean } {
  if (t.mode === "up") return { text: formatClock((now - t.startedAt) / 1000), done: false, urgent: false };
  const left = Math.ceil((t.endsAt - now) / 1000);
  return { text: formatClock(left), done: left <= 0, urgent: left > 0 && left <= 10 };
}

export function parseTimer(v: unknown): TimerState | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (o.mode === "up" && typeof o.startedAt === "number") return { mode: "up", startedAt: o.startedAt };
  if (o.mode === "down" && typeof o.endsAt === "number" && typeof o.seconds === "number")
    return { mode: "down", endsAt: o.endsAt, seconds: o.seconds };
  return null;
}
