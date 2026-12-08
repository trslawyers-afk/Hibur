/** Sends meeting invitations by email; returns the message to show the owner. */
export async function sendInvites(
  meetingId: string,
  emails: string[],
  t: (key: string, values?: Record<string, string | number>) => string,
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(`/api/meetings/${meetingId}/invite`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ emails }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    sent?: number;
    failed?: string[];
    error?: string;
  };
  if (data.error === "email_not_configured")
    return { ok: false, message: t("emailNotConfigured") };
  if (data.error === "invalid")
    return { ok: false, message: t("cohostsInvalid") };
  if (!res.ok) return { ok: false, message: t("invitesFailed") };
  const failed = data.failed ?? [];
  return {
    ok: true,
    message: failed.length
      ? `${t("invitesSent", { count: data.sent ?? 0 })} · ${t("invitesSomeFailed", { list: failed.join(", ") })}`
      : t("invitesSent", { count: data.sent ?? 0 }),
  };
}
