"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export function CancelBooking(props: { id: string; secret: string; alreadyCancelled: boolean; past: boolean; bookAgain: string | null }) {
  const t = useTranslations("booking");
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">(props.alreadyCancelled ? "done" : "idle");
  if (state === "done") {
    return (
      <div className="flex flex-col items-start gap-3" data-testid="cancel-done">
        <p className="font-semibold text-emerald-700">{t("cancelled")}</p>
        {props.bookAgain && (
          <Link href={props.bookAgain} className="btn-primary">
            {t("bookAgain")}
          </Link>
        )}
      </div>
    );
  }
  if (props.past) return <p className="text-slate-600">{t("cancelPast")}</p>;
  return (
    <div className="flex flex-col items-start gap-3">
      <button
        className="btn-primary bg-red-600 hover:bg-red-500"
        disabled={state === "busy"}
        data-testid="cancel-confirm"
        onClick={async () => {
          setState("busy");
          const res = await fetch("/api/book/cancel", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id: props.id, s: props.secret }),
          }).catch(() => null);
          setState(res?.ok ? "done" : "error");
        }}
      >
        {t("cancelConfirm")}
      </button>
      {state === "error" && <p className="text-sm text-red-600">{t("failed")}</p>}
    </div>
  );
}
