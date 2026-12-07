"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";

export function DeleteAccountForm() {
  const t = useTranslations("privacySettings");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        if (!confirm(t("deleteConfirm"))) return;
        setBusy(true);
        setError(null);
        const r = await fetch("/api/account/delete", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password: fd.get("password"), confirm: fd.get("understand") === "on" }),
        });
        setBusy(false);
        if (r.ok) {
          router.replace("/?deleted=1");
          router.refresh();
        } else {
          const { error } = await r.json().catch(() => ({ error: "" }));
          setError(error === "wrong_password" ? t("wrongPassword") : error === "rate_limited" ? t("rateLimited") : t("deleteFailed"));
        }
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        {t("passwordLabel")}
        <input className="input" type="password" name="password" required autoComplete="current-password" dir="ltr" data-testid="delete-password" />
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="understand" required className="mt-1" data-testid="delete-understand" />
        <span>{t("understand")}</span>
      </label>
      {error && (
        <p className="rounded-md bg-red-50 p-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <button className="btn-primary bg-red-700 hover:bg-red-800" disabled={busy} type="submit" data-testid="delete-account">
        {t("deleteButton")}
      </button>
    </form>
  );
}
