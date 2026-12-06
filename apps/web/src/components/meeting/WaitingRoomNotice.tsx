"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

interface Req {
  id: string;
  name: string;
}

/** Shown to hosts/co-hosts: people waiting to be admitted */
export function WaitingRoomNotice({ api }: { api: (path: string, body?: unknown, method?: string) => Promise<{ ok: boolean; data: { requests?: Req[] } }> }) {
  const t = useTranslations("host");
  const [requests, setRequests] = useState<Req[]>([]);

  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      const r = await api("requests", undefined, "GET").catch(() => null);
      if (!stopped && r?.ok) setRequests(r.data.requests ?? []);
      if (!stopped) setTimeout(tick, 3000);
    };
    tick();
    return () => {
      stopped = true;
    };
  }, [api]);

  async function decide(requestId: string, approve: boolean) {
    setRequests((rs) => (requestId === "all" ? [] : rs.filter((r) => r.id !== requestId)));
    await api("requests", { requestId, approve });
  }

  if (requests.length === 0) return null;
  return (
    <div className="absolute end-3 top-3 z-30 w-72 rounded-xl bg-white p-3 text-slate-900 shadow-xl" data-testid="waiting-notice">
      <p className="mb-2 text-sm font-semibold">{t("waitingCount", { count: requests.length })}</p>
      <ul className="max-h-60 space-y-2 overflow-y-auto">
        {requests.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate">{r.name}</span>
            <span className="flex shrink-0 gap-1">
              <button className="rounded bg-brand px-2 py-1 text-xs text-white" onClick={() => decide(r.id, true)} data-testid="admit">
                {t("admit")}
              </button>
              <button className="rounded border px-2 py-1 text-xs" onClick={() => decide(r.id, false)} data-testid="deny">
                {t("deny")}
              </button>
            </span>
          </li>
        ))}
      </ul>
      {requests.length > 1 && (
        <button className="mt-2 w-full rounded bg-slate-100 py-1 text-xs" onClick={() => decide("all", true)}>
          {t("admitAll")}
        </button>
      )}
    </div>
  );
}
