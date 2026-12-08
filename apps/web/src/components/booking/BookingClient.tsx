"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarCheck, ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "@/i18n/navigation";

interface Booked {
  meetingId: string;
  bookingId: string;
  cancelSecret: string;
  startsAt: string;
}

/** The client's side of the booking page: pick a day and a time, then leave contact details */
export function BookingClient(props: { slug: string; ownerTimezone: string; durationMinutes: number }) {
  const t = useTranslations("booking");
  const locale = useLocale();
  const [slots, setSlots] = useState<string[] | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booked, setBooked] = useState<Booked | null>(null);
  const [tz, setTz] = useState(props.ownerTimezone);

  async function load() {
    const res = await fetch(`/api/book/${props.slug}`).catch(() => null);
    const data = res?.ok ? ((await res.json()) as { slots: string[] }) : null;
    setSlots(data?.slots ?? []);
  }
  useEffect(() => {
    // Times are shown in the visitor's own time zone
    setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || props.ownerTimezone);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
  const days = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const s of slots ?? []) m.set(dayKey(s), [...(m.get(dayKey(s)) ?? []), s]);
    return [...m.entries()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, tz]);
  useEffect(() => {
    if (days.length && (!day || !days.some(([k]) => k === day))) setDay(days[0][0]);
  }, [days, day]);

  const fmtDay = (key: string) =>
    new Intl.DateTimeFormat(locale === "he" ? "he-IL" : "en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${key}T12:00:00Z`));
  const fmtTime = (iso: string) => new Intl.DateTimeFormat(locale === "he" ? "he-IL" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz }).format(new Date(iso));
  const fmtFull = (iso: string) =>
    new Intl.DateTimeFormat(locale === "he" ? "he-IL" : "en-GB", { dateStyle: "full", timeStyle: "short", timeZone: tz }).format(new Date(iso));

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!chosen) return;
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/book/${props.slug}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        startsAt: chosen,
        name: f.get("name"),
        email: f.get("email"),
        phone: f.get("phone") || undefined,
        note: f.get("note") || undefined,
        website: f.get("website") || undefined,
      }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      const data = (await res.json()) as Omit<Booked, "startsAt">;
      setBooked({ ...data, startsAt: chosen });
      return;
    }
    if (res?.status === 409) {
      setError(t("slotTaken"));
      setChosen(null);
      void load();
    } else setError(res?.status === 400 ? t("invalid") : t("failed"));
  }

  if (booked) {
    return (
      <section className="card flex flex-col items-start gap-3" data-testid="booking-done">
        <CalendarCheck className="text-brand" size={36} />
        <h2 className="text-xl font-bold">{t("doneTitle")}</h2>
        <p>{fmtFull(booked.startsAt)}</p>
        <p className="text-slate-600">{t("doneText")}</p>
        <div className="flex flex-wrap gap-2">
          <Link href={`/m/${booked.meetingId}`} className="btn-primary">
            {t("meetingLink")}
          </Link>
          <Link href={`/book/cancel/${booked.bookingId}?s=${booked.cancelSecret}`} className="btn-secondary">
            {t("cancel")}
          </Link>
        </div>
      </section>
    );
  }

  if (slots === null) return <p className="text-slate-500">{t("loading")}</p>;
  if (slots.length === 0) return <p className="card text-slate-600" data-testid="booking-none">{t("noSlots")}</p>;
  const dayIndex = days.findIndex(([k]) => k === day);
  const times = days[dayIndex]?.[1] ?? [];

  return (
    <div className="flex flex-col gap-5">
      <section className="card flex flex-col gap-4">
        <h2 className="font-semibold">{t("pickDay")}</h2>
        <div className="flex items-center gap-2">
          <button type="button" className="rounded-full p-1 hover:bg-slate-100 disabled:opacity-30" disabled={dayIndex <= 0} onClick={() => setDay(days[dayIndex - 1][0])} aria-label={t("prev")}>
            <ChevronRight size={20} className="rtl:rotate-0 ltr:rotate-180" />
          </button>
          <div className="flex flex-1 gap-2 overflow-x-auto pb-1" data-testid="booking-days">
            {days.map(([k, list]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setDay(k);
                  setChosen(null);
                }}
                className={`shrink-0 rounded-xl border px-3 py-2 text-sm ${k === day ? "border-brand bg-brand text-white" : "border-slate-200 hover:border-brand"}`}
              >
                <div className="font-semibold">{fmtDay(k)}</div>
                <div className={`text-xs ${k === day ? "text-white/80" : "text-slate-500"}`}>{t("slotsCount", { n: list.length })}</div>
              </button>
            ))}
          </div>
          <button type="button" className="rounded-full p-1 hover:bg-slate-100 disabled:opacity-30" disabled={dayIndex >= days.length - 1} onClick={() => setDay(days[dayIndex + 1][0])} aria-label={t("next")}>
            <ChevronLeft size={20} className="rtl:rotate-0 ltr:rotate-180" />
          </button>
        </div>
        <h2 className="font-semibold">{t("pickTime")}</h2>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" data-testid="booking-times">
          {times.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setChosen(s)}
              className={`rounded-lg border py-2 text-sm ${s === chosen ? "border-brand bg-brand text-white" : "border-slate-200 hover:border-brand"}`}
              data-testid="booking-time"
            >
              {fmtTime(s)}
            </button>
          ))}
        </div>
        {tz !== props.ownerTimezone && <p className="text-xs text-slate-500">{t("yourTimezone", { tz })}</p>}
      </section>

      {chosen && (
        <form onSubmit={submit} className="card flex flex-col gap-3" data-testid="booking-form">
          <h2 className="font-semibold">{t("yourDetails", { when: fmtFull(chosen) })}</h2>
          <label className="flex flex-col gap-1 text-sm">
            {t("name")}
            <input name="name" required minLength={2} maxLength={80} className="input" autoComplete="name" data-testid="booking-name" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("email")}
            <input name="email" type="email" required maxLength={254} className="input" autoComplete="email" dir="ltr" data-testid="booking-email" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("phone")}
            <input name="phone" type="tel" maxLength={30} className="input" autoComplete="tel" dir="ltr" pattern="[0-9+\-() ]*" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("note")}
            <textarea name="note" maxLength={500} rows={3} className="input" />
          </label>
          {/* Left empty by people; bots fill it */}
          <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
          <p className="text-xs text-slate-500">{t("privacy")}</p>
          {error && <p className="text-sm text-red-600" data-testid="booking-error">{error}</p>}
          <button className="btn-primary self-start" disabled={busy} data-testid="booking-submit">
            {busy ? t("booking") : t("book")}
          </button>
        </form>
      )}
      {error && !chosen && <p className="text-sm text-red-600" data-testid="booking-error">{error}</p>}
    </div>
  );
}
