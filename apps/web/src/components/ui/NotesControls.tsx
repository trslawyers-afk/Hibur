"use client";

import { useState } from "react";
import { useRouter } from "@/i18n/navigation";

export function SummarizeNotesButton({ id, label, errorText }: { id: string; label: string; errorText: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        className="btn-secondary"
        disabled={busy}
        data-testid="notes-summarize"
        onClick={async () => {
          setBusy(true);
          setErr(false);
          const r = await fetch(`/api/notes/${id}`, { method: "POST" });
          setBusy(false);
          if (!r.ok) setErr(true);
          setTimeout(() => router.refresh(), 1500);
        }}
      >
        {label}
      </button>
      {err && <span className="text-sm text-red-700">{errorText}</span>}
    </span>
  );
}

export function DeleteNotesButton({ id, label, confirmText }: { id: string; label: string; confirmText: string }) {
  const router = useRouter();
  return (
    <button
      className="btn-secondary text-red-700"
      data-testid="notes-delete"
      onClick={async () => {
        if (!confirm(confirmText)) return;
        await fetch(`/api/notes/${id}`, { method: "DELETE" });
        router.push("/dashboard/notes");
        router.refresh();
      }}
    >
      {label}
    </button>
  );
}
