"use client";

import { useEffect, useState } from "react";
import { useRouter } from "@/i18n/navigation";

/** Refreshes the server-rendered page while an AI job is queued/running. */
export function AutoRefresh({ active, seconds = 5 }: { active: boolean; seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [active, seconds, router]);
  return null;
}

export function TranscribeButton({ id, label, errorText }: { id: string; label: string; errorText: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        className="btn-secondary"
        disabled={busy}
        data-testid="transcribe"
        onClick={async () => {
          setBusy(true);
          setErr(false);
          const r = await fetch(`/api/recordings/${id}/transcribe`, { method: "POST" });
          setBusy(false);
          if (!r.ok) setErr(true);
          router.refresh();
        }}
      >
        {label}
      </button>
      {err && <span className="text-sm text-red-700">{errorText}</span>}
    </span>
  );
}

export function DeleteTranscriptButton({ id, label, confirmText }: { id: string; label: string; confirmText: string }) {
  const router = useRouter();
  return (
    <button
      className="btn-secondary text-red-700"
      data-testid="delete-transcript"
      onClick={async () => {
        if (!confirm(confirmText)) return;
        await fetch(`/api/recordings/${id}/transcript`, { method: "DELETE" });
        router.refresh();
      }}
    >
      {label}
    </button>
  );
}
