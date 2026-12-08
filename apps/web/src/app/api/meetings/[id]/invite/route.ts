import { NextResponse } from "next/server";
import { z } from "zod";
import { product } from "@hibur/config";
import { getCurrentUser } from "@/server/session";
import { getMeetingWithOwner } from "@/server/meetings";
import { meetingIcs, meetingLink } from "@/server/invites";
import { email } from "@/server/providers/email";
import { rateLimit } from "@/server/rate-limit";
import { audit } from "@/server/audit";

const Body = z.object({ emails: z.array(z.string().trim().toLowerCase().email()).min(1).max(50) });

/** Owner sends calendar invitations by email (with an .ics attachment). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await rateLimit("invite", 10))) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  const found = await getMeetingWithOwner(id);
  if (!user || !found || found.owner.id !== user.id) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });

  // Without a mail setup (GMAIL_ADDRESS / SMTP) messages would only be written to the server log
  if (email().id === "console" && process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "email_not_configured" }, { status: 503 });
  }

  const { meeting } = found;
  const link = meetingLink(meeting);
  const ics = meetingIcs(meeting, user);
  const when = meeting.scheduledAt
    ? new Intl.DateTimeFormat("he-IL", { dateStyle: "full", timeStyle: "short", timeZone: meeting.timezone }).format(meeting.scheduledAt)
    : "";
  const text = [
    `${user.name} מזמין/ה אותך לפגישה: ${meeting.title}`,
    when && `מועד: ${when}`,
    `להצטרפות: ${link}`,
    "",
    `${user.name} invited you to: ${meeting.title}`,
    `Join: ${link}`,
  ]
    .filter((l) => l !== "")
    .join("\n");
  const html = `<div dir="rtl" style="font-family:Arial,sans-serif">
<p><b>${escapeHtml(user.name)}</b> מזמין/ה אותך לפגישה: <b>${escapeHtml(meeting.title)}</b></p>
${when ? `<p>מועד: ${escapeHtml(when)}</p>` : ""}
<p><a href="${link}" style="background:${product.brandColor};color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">הצטרפות לפגישה</a></p>
<p style="color:#666">${link}</p></div>`;

  let sent = 0;
  const failed: string[] = [];
  for (const to of [...new Set(parsed.data.emails)]) {
    try {
      await email().send({
        to,
        subject: `הזמנה: ${meeting.title}`,
        text,
        html,
        attachments: [{ filename: "invite.ics", content: ics, contentType: "text/calendar; method=REQUEST; charset=utf-8" }],
      });
      sent++;
    } catch (e) {
      console.error("invite email failed", e);
      failed.push(to);
    }
  }
  if (sent === 0) return NextResponse.json({ error: "send_failed", failed }, { status: 502 });
  await audit("meeting.invite", { userId: user.id, meetingId: id, details: { count: sent } });
  return NextResponse.json({ sent, failed });
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
