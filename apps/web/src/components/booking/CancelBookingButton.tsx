"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

/** The owner cancels a booked meeting; the client gets an email */
export function CancelBookingButton({ id }: { id: string }) {
  const t = useTranslations("booking");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn-secondary px-3 py-1 text-sm"
      disabled={busy}
      data-testid="booking-cancel"
      onClick={async () => {
        if (!window.confirm(t("ownerCancelConfirm"))) return;
        setBusy(true);
        await fetch(`/api/bookings/${id}/cancel`, { method: "POST" }).catch(() => null);
        setBusy(false);
        router.refresh();
      }}
    >
      {t("cancel")}
    </button>
  );
}
