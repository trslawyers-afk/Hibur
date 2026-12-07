"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const f = new FormData(e.currentTarget);
    const body =
      mode === "login"
        ? { email: f.get("email"), password: f.get("password") }
        : {
            name: f.get("name"),
            email: f.get("email"),
            password: f.get("password"),
            locale,
            acceptPrivacy: f.get("acceptPrivacy") === "on",
          };
    const res = await fetch(`/api/auth/${mode}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (res.ok) {
      const params = new URLSearchParams(window.location.search);
      const next = params.get("next");
      window.location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : `/${locale === "he" ? "" : locale + "/"}dashboard`;
      return;
    }
    const { error } = await res.json().catch(() => ({ error: "" }));
    setError(
      error === "invalid_credentials"
        ? t("invalidCredentials")
        : error === "email_taken"
          ? t("emailTaken")
          : error === "rate_limited"
            ? t("rateLimited")
            : tc("error"),
    );
  }

  return (
    <form onSubmit={onSubmit} className="card mx-auto mt-16 flex w-full max-w-sm flex-col gap-4">
      <h1 className="text-2xl font-bold">{mode === "login" ? t("loginTitle") : t("registerTitle")}</h1>
      {mode === "register" && (
        <label className="flex flex-col gap-1 text-sm">
          {t("name")}
          <input className="input" name="name" required maxLength={80} autoComplete="name" />
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm">
        {t("email")}
        <input className="input" name="email" type="email" required autoComplete="email" dir="ltr" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("password")}
        <input
          className="input"
          name="password"
          type="password"
          required
          minLength={mode === "register" ? 8 : 1}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          dir="ltr"
        />
        {mode === "register" && <span className="text-xs text-slate-500">{t("passwordRule")}</span>}
      </label>
      {mode === "register" && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="acceptPrivacy" required className="mt-1" />
          <span>
            {t("privacyConsent")} (
            <Link className="text-brand underline" href="/privacy" target="_blank">
              {t("privacyPolicyLink")}
            </Link>
            )
          </span>
        </label>
      )}
      {error && (
        <p className="rounded-md bg-red-50 p-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <button className="btn-primary" disabled={busy} type="submit">
        {mode === "login" ? t("submitLogin") : t("submitRegister")}
      </button>
      <p className="text-center text-sm text-slate-600">
        {mode === "login" ? t("noAccount") : t("haveAccount")}{" "}
        <Link className="text-brand underline" href={mode === "login" ? "/register" : "/login"}>
          {mode === "login" ? tc("register") : tc("login")}
        </Link>
      </p>
    </form>
  );
}
