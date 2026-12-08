"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { CopyLinkButton } from "./CopyLinkButton";
import { splitEmails } from "@/lib/emails";

export function MeetingActions({ meetingId, cohostEmails }: { meetingId: string; cohostEmails: string[] }) {
  const t = useTranslations("dashboard");
  const router = useRouter();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [emails, setEmails] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [cohostsOpen, setCohostsOpen] = useState(false);
  const [cohosts, setCohosts] = useState(cohostEmails.join(", "));

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        <CopyLinkButton meetingId={meetingId} label={t("copyLink")} />
        <a className="btn-secondary" href={`/api/meetings/${meetingId}/ics`} data-testid="download-ics">
          {t("addToCalendar")}
        </a>
        <button className="btn-secondary" onClick={() => setInviteOpen((o) => !o)} data-testid="invite-open">
          {t("invite")}
        </button>
        <button className="btn-secondary" onClick={() => setCohostsOpen((o) => !o)} data-testid="cohosts-open">
          {t("cohosts")}
          {cohostEmails.length > 0 && ` (${cohostEmails.length})`}
        </button>
        <button
          className="btn-secondary text-red-700"
          onClick={async () => {
            if (!confirm(t("deleteConfirm"))) return;
            await fetch(`/api/meetings/${meetingId}`, { method: "DELETE" });
            router.refresh();
          }}
        >
          {t("delete")}
        </button>
      </div>
      {inviteOpen && (
        <form
          className="flex w-full max-w-md gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const list = emails
              .split(/[\s,;]+/)
              .map((s) => s.trim())
              .filter(Boolean);
            const res = await fetch(`/api/meetings/${meetingId}/invite`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ emails: list }),
            });
            const data = await res.json().catch(() => ({}));
            setStatus(res.ok ? t("invitesSent", { count: data.sent }) : t("invitesFailed"));
            if (res.ok) setEmails("");
          }}
        >
          <input
            className="input"
            value={emails}
            onChange={(e) => setEmails(e.target.value)}
            placeholder={t("invitePlaceholder")}
            dir="ltr"
            data-testid="invite-emails"
          />
          <button className="btn-primary" data-testid="invite-send">
            {t("send")}
          </button>
        </form>
      )}
      {cohostsOpen && (
        <form
          className="flex w-full max-w-md flex-col gap-1"
          onSubmit={async (e) => {
            e.preventDefault();
            const res = await fetch(`/api/meetings/${meetingId}`, {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ cohostEmails: splitEmails(cohosts) }),
            });
            setStatus(res.ok ? t("cohostsSaved") : t("cohostsInvalid"));
            if (res.ok) {
              setCohostsOpen(false);
              router.refresh();
            }
          }}
        >
          <span className="text-xs text-slate-600">{t("cohostsHint")}</span>
          <div className="flex gap-2">
            <input
              className="input"
              value={cohosts}
              onChange={(e) => setCohosts(e.target.value)}
              placeholder={t("cohostsPlaceholder")}
              dir="ltr"
              data-testid="cohosts-emails"
            />
            <button className="btn-primary" data-testid="cohosts-save">
              {t("save")}
            </button>
          </div>
        </form>
      )}
      {status && <p className="text-xs text-slate-600" data-testid="invite-status">{status}</p>}
    </div>
  );
}
