import { product } from "@hibur/config";
import type { Meeting, User } from "@/server/db/schema";
import { env } from "@/server/env";
import { buildIcs, type Recurrence } from "@/lib/schedule";
import { formatMeetingId } from "@/lib/ids";

export function meetingLink(m: Meeting) {
  return `${env.APP_URL.replace(/\/$/, "")}/m/${m.id}`;
}

export function meetingIcs(m: Meeting, owner: User) {
  const url = meetingLink(m);
  const lines = [
    `${product.nameHe} / ${product.name}`,
    `קישור לפגישה / Join: ${url}`,
    `קוד פגישה / Code: ${formatMeetingId(m.id)}`,
    m.passwordHash ? "הפגישה מוגנת בסיסמה – המארח ישלח אותה בנפרד / Password protected" : "",
  ].filter(Boolean);
  return buildIcs({
    uid: `${m.id}@hibur`,
    title: m.title,
    description: lines.join("\n"),
    url,
    start: m.scheduledAt ?? m.createdAt,
    durationMinutes: m.durationMinutes,
    timeZone: m.timezone,
    recurrence: m.recurrence as Recurrence,
    recurrenceCount: m.recurrenceCount,
    organizerName: owner.name,
    method: "REQUEST",
  });
}
