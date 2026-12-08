"use client";

import { useState } from "react";
import { cleanEmails, splitEmails } from "@/lib/emails";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { sendInvites } from "./sendInvites";

export function CreateMeetingForm({ defaultTitle }: { defaultTitle: string }) {
  const t = useTranslations("dashboard");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [schedule, setSchedule] = useState(false);
  const [recurrence, setRecurrence] = useState("none");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <form
      className="card mt-6 flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        let scheduledAt: string | null = null;
        if (schedule && f.get("date") && f.get("time")) {
          // Interpreted in the browser's local time zone
          scheduledAt = new Date(`${f.get("date")}T${f.get("time")}`).toISOString();
        }
        const participants = cleanEmails(splitEmails(String(f.get("participants") ?? "")), 50);
        if (participants === null) {
          setError(t("participantsInvalid"));
          return;
        }
        const cohostEmails = splitEmails(String(f.get("cohosts") ?? ""));
        setBusy(true);
        setNotice(null);
        const res = await fetch("/api/meetings", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            title: f.get("title") || defaultTitle,
            password: f.get("password") || null,
            waitingRoom: f.get("waitingRoom") === "on",
            e2ee: f.get("e2ee") === "on",
            scheduledAt,
            durationMinutes: Number(f.get("duration") || 60),
            recurrence: schedule ? recurrence : "none",
            recurrenceCount: schedule && recurrence !== "none" ? Number(f.get("count") || 10) : null,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            cohostEmails,
          }),
        });
        setError(res.ok ? null : res.status === 400 ? t("cohostsInvalid") : t("createFailed"));
        if (res.ok) {
          // Invite the participants (and the co-hosts) by email
          const { id } = (await res.json()) as { id: string };
          const to = [...new Set([...participants, ...cohostEmails.map((e) => e.toLowerCase())])];
          if (to.length) {
            const r = await sendInvites(id, to, t);
            if (r.ok) setNotice(r.message);
            else setError(r.message);
          }
        }
        setBusy(false);
        if (res.ok) {
          form.reset();
          setSchedule(false);
          setRecurrence("none");
          router.refresh();
        }
      }}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex flex-1 flex-col gap-1 text-sm">
          {t("meetingTitle")}
          <input className="input" name="title" placeholder={defaultTitle} maxLength={120} />
        </label>
        <label className="flex flex-col gap-1 text-sm sm:w-56">
          {t("passwordOptional")}
          <input className="input" name="password" type="text" maxLength={100} autoComplete="off" dir="ltr" />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        {t("participantsOptional")}
        <input className="input" name="participants" placeholder={t("cohostsPlaceholder")} dir="ltr" data-testid="opt-participants" />
        <span className="text-xs text-slate-500">{t("participantsHint")}</span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("cohostsOptional")}
        <input className="input" name="cohosts" placeholder={t("cohostsPlaceholder")} dir="ltr" data-testid="opt-cohosts" />
        <span className="text-xs text-slate-500">{t("cohostsHint")}</span>
      </label>
      {notice && (
        <p className="text-sm text-emerald-700" data-testid="create-invite-status">
          {notice}
        </p>
      )}
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="waitingRoom" data-testid="opt-waiting-room" />
          {t("waitingRoom")}
        </label>
        <label className="flex items-center gap-2" title={t("e2eeHint")}>
          <input type="checkbox" name="e2ee" data-testid="opt-e2ee" />
          {t("e2ee")}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={schedule} onChange={(e) => setSchedule(e.target.checked)} data-testid="opt-schedule" />
          {t("scheduleLater")}
        </label>
      </div>
      {schedule && (
        <div className="grid gap-3 sm:grid-cols-5">
          <label className="flex flex-col gap-1 text-sm">
            {t("date")}
            <input className="input" type="date" name="date" required data-testid="sched-date" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("time")}
            <input className="input" type="time" name="time" required data-testid="sched-time" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("duration")}
            <select className="input" name="duration" defaultValue="60">
              {[15, 30, 45, 60, 90, 120, 180].map((m) => (
                <option key={m} value={m}>
                  {t("minutes", { m })}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("repeat")}
            <select className="input" value={recurrence} onChange={(e) => setRecurrence(e.target.value)} data-testid="sched-repeat">
              <option value="none">{t("repeatNone")}</option>
              <option value="daily">{t("repeatDaily")}</option>
              <option value="weekly">{t("repeatWeekly")}</option>
              <option value="monthly">{t("repeatMonthly")}</option>
            </select>
          </label>
          {recurrence !== "none" && (
            <label className="flex flex-col gap-1 text-sm">
              {t("occurrences")}
              <input className="input" type="number" name="count" min={2} max={100} defaultValue={10} />
            </label>
          )}
        </div>
      )}
      <div>
        <button className="btn-primary" disabled={busy} data-testid="create-meeting">
          {t("create")}
        </button>
      </div>
    </form>
  );
}
