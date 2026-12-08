"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Copy, ExternalLink, Plus, Trash2 } from "lucide-react";
import type { BookingSettings } from "@/lib/booking";

const DAYS = ["0", "1", "2", "3", "4", "5", "6"] as const;

export function BookingSettingsForm(props: { appUrl: string; initialSlug: string; initial: BookingSettings }) {
  const t = useTranslations("bookingSettings");
  const [s, setS] = useState<BookingSettings>(props.initial);
  const [slug, setSlug] = useState(props.initialSlug);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error" | "taken">("idle");
  const [copied, setCopied] = useState(false);
  const url = `${props.appUrl}/book/${slug}`;
  const set = <K extends keyof BookingSettings>(k: K, v: BookingSettings[K]) => {
    setS((o) => ({ ...o, [k]: v }));
    setStatus("idle");
  };
  const setDay = (d: (typeof DAYS)[number], windows: { from: string; to: string }[]) => set("weekly", { ...s.weekly, [d]: windows });

  async function save() {
    setStatus("saving");
    const res = await fetch("/api/account/booking", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug, settings: { ...s, timezone: s.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone } }),
    }).catch(() => null);
    setStatus(res?.ok ? "saved" : res?.status === 409 ? "taken" : "error");
  }

  const num = (k: "durationMinutes" | "bufferMinutes" | "minNoticeHours" | "daysAhead", min: number, max: number) => (
    <input
      type="number"
      className="input w-24"
      min={min}
      max={max}
      value={s[k]}
      onChange={(e) => set(k, Math.max(min, Math.min(max, Number(e.target.value) || min)))}
      data-testid={`bs-${k}`}
    />
  );

  return (
    <section className="card flex flex-col gap-5" data-testid="booking-settings">
      <label className="flex items-center gap-3 text-base font-semibold">
        <input type="checkbox" checked={s.enabled} onChange={(e) => set("enabled", e.target.checked)} data-testid="bs-enabled" className="h-5 w-5" />
        {t("enabled")}
      </label>

      <div className="flex flex-col gap-1 text-sm">
        {t("address")}
        <div className="flex flex-wrap items-center gap-1" dir="ltr">
          <span className="text-slate-500">{props.appUrl}/book/</span>
          <input
            className="input w-48"
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
              setStatus("idle");
            }}
            maxLength={40}
            data-testid="bs-slug"
          />
        </div>
        <span className="text-xs text-slate-500">{t("addressHint")}</span>
      </div>

      <label className="flex flex-col gap-1 text-sm">
        {t("meetingTitle")}
        <input className="input" value={s.title} maxLength={80} onChange={(e) => set("title", e.target.value)} data-testid="bs-title" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("pageIntro")}
        <textarea className="input" rows={2} maxLength={500} value={s.intro} onChange={(e) => set("intro", e.target.value)} />
      </label>

      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <label className="flex items-center justify-between gap-2">{t("duration")} {num("durationMinutes", 10, 240)}</label>
        <label className="flex items-center justify-between gap-2">{t("buffer")} {num("bufferMinutes", 0, 120)}</label>
        <label className="flex items-center justify-between gap-2">{t("notice")} {num("minNoticeHours", 0, 336)}</label>
        <label className="flex items-center justify-between gap-2">{t("daysAhead")} {num("daysAhead", 1, 90)}</label>
      </div>

      <div className="flex flex-col gap-2">
        <h2 className="font-semibold">{t("weekly")}</h2>
        {DAYS.map((d) => {
          const windows = s.weekly[d] ?? [];
          return (
            <div key={d} className="flex flex-wrap items-center gap-2 text-sm" data-testid={`bs-day-${d}`}>
              <label className="flex w-24 items-center gap-2">
                <input
                  type="checkbox"
                  checked={windows.length > 0}
                  onChange={(e) => setDay(d, e.target.checked ? [{ from: "09:00", to: "17:00" }] : [])}
                />
                {t(`day${d}`)}
              </label>
              {windows.length === 0 && <span className="text-slate-400">{t("closed")}</span>}
              {windows.map((w, i) => (
                <span key={i} className="flex items-center gap-1" dir="ltr">
                  <input type="time" className="input w-28" value={w.from} onChange={(e) => setDay(d, windows.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} />
                  –
                  <input type="time" className="input w-28" value={w.to} onChange={(e) => setDay(d, windows.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} />
                  <button type="button" className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={() => setDay(d, windows.filter((_, j) => j !== i))} aria-label={t("remove")}>
                    <Trash2 size={14} />
                  </button>
                </span>
              ))}
              {windows.length > 0 && windows.length < 3 && (
                <button type="button" className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={() => setDay(d, [...windows, { from: "18:00", to: "20:00" }])} aria-label={t("addHours")} title={t("addHours")}>
                  <Plus size={14} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={s.waitingRoom} onChange={(e) => set("waitingRoom", e.target.checked)} />
          {t("waitingRoom")}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={s.e2ee} onChange={(e) => set("e2ee", e.target.checked)} data-testid="bs-e2ee" />
          {t("e2ee")}
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" onClick={save} disabled={status === "saving"} data-testid="bs-save">
          {status === "saving" ? t("saving") : t("save")}
        </button>
        {status === "saved" && <span className="text-sm text-emerald-700" data-testid="bs-saved">{t("saved")}</span>}
        {status === "taken" && <span className="text-sm text-red-600">{t("taken")}</span>}
        {status === "error" && <span className="text-sm text-red-600">{t("error")}</span>}
      </div>

      {status === "saved" && s.enabled && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-3 text-sm">
          <span className="font-semibold">{t("yourLink")}</span>
          <a href={url} target="_blank" rel="noreferrer" className="text-brand underline" dir="ltr" data-testid="bs-link">
            {url}
          </a>
          <button
            type="button"
            className="btn-secondary px-2 py-1 text-xs"
            onClick={() => {
              void navigator.clipboard.writeText(url);
              setCopied(true);
            }}
          >
            <Copy size={14} className="inline" /> {copied ? t("copied") : t("copy")}
          </button>
          <a href={url} target="_blank" rel="noreferrer" className="btn-secondary px-2 py-1 text-xs">
            <ExternalLink size={14} className="inline" /> {t("open")}
          </a>
        </div>
      )}
    </section>
  );
}
