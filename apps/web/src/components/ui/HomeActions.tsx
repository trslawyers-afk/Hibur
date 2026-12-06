"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { normalizeMeetingInput } from "@/lib/ids";

export function HomeActions({ loggedIn, defaultTitle }: { loggedIn: boolean; defaultTitle: string }) {
  const t = useTranslations("home");
  const td = useTranslations("dashboard");
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  async function newMeeting() {
    if (!loggedIn) return router.push("/login");
    setBusy(true);
    const res = await fetch("/api/meetings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: td("defaultTitle", { name: defaultTitle }) }),
    });
    setBusy(false);
    if (res.ok) {
      const { id } = await res.json();
      router.push(`/m/${id}`);
    }
  }

  return (
    <div className="mt-10 flex w-full flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-center">
      <button className="btn-primary px-6 py-3 text-lg" onClick={newMeeting} disabled={busy} data-testid="new-meeting">
        {t("newMeeting")}
      </button>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const id = normalizeMeetingInput(code);
          if (id) router.push(`/m/${id}`);
        }}
      >
        <input
          className="input sm:w-64"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={t("joinPlaceholder")}
          dir="ltr"
        />
        <button className="btn-secondary" type="submit">
          {t("join")}
        </button>
      </form>
      {!loggedIn && <p className="text-sm text-slate-500 sm:hidden">{t("loginToCreate")}</p>}
    </div>
  );
}
