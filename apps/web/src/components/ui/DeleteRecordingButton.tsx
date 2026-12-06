"use client";

import { useRouter } from "@/i18n/navigation";

export function DeleteRecordingButton({ id, label, confirmText }: { id: string; label: string; confirmText: string }) {
  const router = useRouter();
  return (
    <button
      className="btn-secondary text-red-700"
      onClick={async () => {
        if (!confirm(confirmText)) return;
        await fetch(`/api/recordings/${id}`, { method: "DELETE" });
        router.refresh();
      }}
    >
      {label}
    </button>
  );
}
