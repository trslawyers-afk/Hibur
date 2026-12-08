"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Copy } from "lucide-react";

/**
 * Two-way calendar sync without signing in to Google or Microsoft:
 * 1) my calendar's secret iCal address → its busy times are not offered on my booking page;
 * 2) a secret address of my meetings here → Google Calendar / Outlook subscribe to it.
 */
export function CalendarSync(props: { appUrl: string; connected: boolean; feedToken: string | null }) {
  const t = useTranslations("bookingSettings");
  const [connected, setConnected] = useState(props.connected);
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState(props.feedToken);
  const [copied, setCopied] = useState(false);
  const feed = token ? `${props.appUrl}/api/calendar/${token}.ics` : null;

  async function call(body: unknown) {
    setBusy(true);
    const res = await fetch("/api/account/booking/calendar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    return { ok: !!res?.ok, status: res?.status ?? 0, data: res ? await res.json().catch(() => ({})) : {} };
  }

  return (
    <section className="card flex flex-col gap-5" data-testid="calendar-sync">
      <h2 className="text-lg font-bold">{t("calendarTitle")}</h2>

      <div className="flex flex-col gap-2 text-sm">
        <h3 className="font-semibold">{t("importTitle")}</h3>
        <p className="text-slate-600">{t("importText")}</p>
        <details className="text-slate-600">
          <summary className="cursor-pointer text-brand">{t("howGoogle")}</summary>
          <ol className="list-decimal ps-5 pt-1">
            <li>{t("google1")}</li>
            <li>{t("google2")}</li>
            <li>{t("google3")}</li>
          </ol>
        </details>
        <details className="text-slate-600">
          <summary className="cursor-pointer text-brand">{t("howOutlook")}</summary>
          <ol className="list-decimal ps-5 pt-1">
            <li>{t("outlook1")}</li>
            <li>{t("outlook2")}</li>
            <li>{t("outlook3")}</li>
          </ol>
        </details>
        {connected ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-emerald-700" data-testid="calendar-connected">✓ {t("connected")}</span>
            <button
              className="btn-secondary px-3 py-1 text-sm"
              disabled={busy}
              onClick={async () => {
                const r = await call({ action: "connect", url: "" });
                if (r.ok) setConnected(false);
              }}
            >
              {t("disconnect")}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <input className="input min-w-0 flex-1" dir="ltr" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" value={url} onChange={(e) => setUrl(e.target.value)} data-testid="calendar-url" />
            <button
              className="btn-primary"
              disabled={busy || !url.trim()}
              data-testid="calendar-connect"
              onClick={async () => {
                const r = await call({ action: "connect", url });
                if (r.ok) {
                  setConnected(true);
                  setUrl("");
                  setMsg({ ok: true, text: t("connectedCount", { n: r.data.events ?? 0 }) });
                } else setMsg({ ok: false, text: t(r.data.error === "bad_url" ? "badUrl" : "unreachable") });
              }}
            >
              {busy ? t("checking") : t("connect")}
            </button>
          </div>
        )}
        {msg && <p className={msg.ok ? "text-emerald-700" : "text-red-600"} data-testid="calendar-msg">{msg.text}</p>}
      </div>

      <div className="flex flex-col gap-2 text-sm">
        <h3 className="font-semibold">{t("exportTitle")}</h3>
        <p className="text-slate-600">{t("exportText")}</p>
        {feed ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <input className="input min-w-0 flex-1 text-xs" dir="ltr" readOnly value={feed} data-testid="calendar-feed" onFocus={(e) => e.currentTarget.select()} />
              <button
                className="btn-secondary px-3 py-1 text-sm"
                onClick={() => {
                  void navigator.clipboard.writeText(feed);
                  setCopied(true);
                }}
              >
                <Copy size={14} className="inline" /> {copied ? t("copied") : t("copy")}
              </button>
            </div>
            <details className="text-slate-600">
              <summary className="cursor-pointer text-brand">{t("howSubscribe")}</summary>
              <ol className="list-decimal ps-5 pt-1">
                <li>{t("subscribeGoogle")}</li>
                <li>{t("subscribeOutlook")}</li>
              </ol>
              <p className="pt-1">{t("subscribeDelay")}</p>
            </details>
            <div className="flex gap-2">
              <button
                className="btn-secondary px-3 py-1 text-xs"
                disabled={busy}
                onClick={async () => {
                  const r = await call({ action: "feed" });
                  if (r.ok) setToken(r.data.token);
                }}
              >
                {t("feedReplace")}
              </button>
              <button
                className="btn-secondary px-3 py-1 text-xs"
                disabled={busy}
                onClick={async () => {
                  const r = await call({ action: "feed_off" });
                  if (r.ok) setToken(null);
                }}
              >
                {t("feedOff")}
              </button>
            </div>
          </>
        ) : (
          <button
            className="btn-primary self-start"
            disabled={busy}
            data-testid="calendar-feed-create"
            onClick={async () => {
              const r = await call({ action: "feed" });
              if (r.ok) setToken(r.data.token);
            }}
          >
            {t("feedCreate")}
          </button>
        )}
      </div>
    </section>
  );
}
