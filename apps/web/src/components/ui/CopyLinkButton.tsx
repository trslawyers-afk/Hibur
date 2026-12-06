"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

export function meetingUrl(meetingId: string) {
  return `${window.location.origin}/m/${meetingId}`;
}

export function CopyLinkButton({ meetingId, label, className }: { meetingId: string; label: string; className?: string }) {
  const tc = useTranslations("common");
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className ?? "btn-secondary"}
      onClick={async () => {
        await navigator.clipboard.writeText(meetingUrl(meetingId)).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? tc("copied") : label}
    </button>
  );
}
