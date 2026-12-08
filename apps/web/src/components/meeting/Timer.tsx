"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { parseTimer, timerView, type TimerRequest } from "@/lib/timer";
import { Dialog } from "./Dialog";

type Api = (path: string, body?: unknown) => Promise<{ ok: boolean }>;

/** Three short beeps when a countdown ends */
function beep() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    for (let i = 0; i < 3; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.15;
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.35);
      osc.stop(ctx.currentTime + i * 0.35 + 0.2);
    }
    setTimeout(() => void ctx.close(), 1500);
  } catch {
    /* no sound available */
  }
}

/** The timer in the meeting header, for everyone */
export function TimerBadge({ raw, canEdit, onEdit }: { raw: unknown; canEdit: boolean; onEdit: () => void }) {
  const t = useTranslations("timer");
  const timer = parseTimer(raw);
  const [now, setNow] = useState(() => Date.now());
  const beeped = useRef<number | null>(null);

  useEffect(() => {
    if (!timer) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [timer]);

  const view = timer ? timerView(timer, now) : null;
  const doneKey = timer?.mode === "down" ? timer.endsAt : null;
  useEffect(() => {
    // Beep once, and only if the countdown ended while I was here (not for an old timer when joining)
    if (view?.done && doneKey && beeped.current !== doneKey && Date.now() - doneKey < 5_000) {
      beeped.current = doneKey;
      beep();
    }
  }, [view?.done, doneKey]);

  if (!timer || !view) return null;
  const color = view.done ? "bg-red-600" : view.urgent ? "bg-amber-400 text-black" : "bg-white/10";
  return (
    <button
      type="button"
      className={`shrink-0 rounded-full px-2 py-0.5 text-xs tabular-nums ${color} ${canEdit ? "hover:brightness-110" : "cursor-default"}`}
      onClick={canEdit ? onEdit : undefined}
      data-testid="timer"
      dir="ltr"
    >
      ⏱ {view.done ? t("timesUp") : view.text}
    </button>
  );
}

/** Hosts and co-hosts start / stop the timer */
export function TimerDialog(props: { api: Api; running: boolean; onClose: () => void; onError: (m: string) => void }) {
  const t = useTranslations("timer");
  const [minutes, setMinutes] = useState("5");

  async function set(timer: TimerRequest) {
    const r = await props.api("moderate", { action: "set_timer", timer });
    if (!r.ok) props.onError(t("failed"));
    props.onClose();
  }

  return (
    <Dialog
      title={t("title")}
      testId="timer-dialog"
      actions={
        <>
          <button className="btn-secondary" onClick={props.onClose}>
            {t("cancel")}
          </button>
          {props.running && (
            <button className="btn bg-red-600 text-white hover:bg-red-500" onClick={() => void set(null)} data-testid="timer-stop">
              {t("stop")}
            </button>
          )}
        </>
      }
    >
      <p className="mb-2">{t("countdown")}</p>
      <div className="mb-3 flex flex-wrap gap-2">
        {[1, 3, 5, 10, 15].map((m) => (
          <button key={m} className="btn-secondary px-3 py-1" onClick={() => void set({ mode: "down", seconds: m * 60 })} data-testid={`timer-${m}`}>
            {t("minutes", { m })}
          </button>
        ))}
      </div>
      <form
        className="mb-4 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const m = Number(minutes);
          if (m > 0 && m <= 240) void set({ mode: "down", seconds: Math.round(m * 60) });
        }}
      >
        <input
          className="input w-24"
          type="number"
          min={0.5}
          max={240}
          step={0.5}
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
          aria-label={t("custom")}
          data-testid="timer-custom"
        />
        <span>{t("minutesUnit")}</span>
        <button className="btn-primary px-3 py-1" type="submit" data-testid="timer-start">
          {t("start")}
        </button>
      </form>
      <button className="btn-secondary w-full" onClick={() => void set({ mode: "up" })} data-testid="timer-stopwatch">
        {t("stopwatch")}
      </button>
    </Dialog>
  );
}
