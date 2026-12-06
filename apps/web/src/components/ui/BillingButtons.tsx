"use client";

import { useState } from "react";

export function UpgradeButton({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn-primary w-full"
      disabled={busy}
      data-testid="upgrade"
      onClick={async () => {
        setBusy(true);
        const res = await fetch("/api/billing/checkout", { method: "POST" });
        const data = await res.json().catch(() => ({}));
        if (data.url) window.location.href = data.url;
        else setBusy(false);
      }}
    >
      {label}
    </button>
  );
}

export function CancelButton({ label, confirmText }: { label: string; confirmText: string }) {
  return (
    <button
      className="btn-secondary text-red-700"
      data-testid="cancel-subscription"
      onClick={async () => {
        if (!confirm(confirmText)) return;
        await fetch("/api/billing/cancel", { method: "POST" });
        window.location.reload();
      }}
    >
      {label}
    </button>
  );
}

export function MockPayButton({ sessionId, label, doneUrl }: { sessionId: string; label: string; doneUrl: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn-primary w-full"
      disabled={busy}
      data-testid="mock-pay"
      onClick={async () => {
        setBusy(true);
        const res = await fetch("/api/billing/complete", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sessionId }),
        });
        if (res.ok) window.location.href = doneUrl;
        else setBusy(false);
      }}
    >
      {label}
    </button>
  );
}
