"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";

export function CreateMeetingForm({ defaultTitle }: { defaultTitle: string }) {
  const t = useTranslations("dashboard");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="card mt-6 flex flex-col gap-3 sm:flex-row sm:items-end"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        const res = await fetch("/api/meetings", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: f.get("title") || defaultTitle, password: f.get("password") || null }),
        });
        setBusy(false);
        if (res.ok) router.refresh();
        (e.target as HTMLFormElement).reset();
      }}
    >
      <label className="flex flex-1 flex-col gap-1 text-sm">
        {t("meetingTitle")}
        <input className="input" name="title" placeholder={defaultTitle} maxLength={120} />
      </label>
      <label className="flex flex-col gap-1 text-sm sm:w-56">
        {t("passwordOptional")}
        <input className="input" name="password" type="text" maxLength={100} autoComplete="off" dir="ltr" />
      </label>
      <button className="btn-primary" disabled={busy} data-testid="create-meeting">
        {t("create")}
      </button>
    </form>
  );
}
