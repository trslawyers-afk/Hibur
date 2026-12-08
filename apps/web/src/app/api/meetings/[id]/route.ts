import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { audit } from "@/server/audit";
import { deleteRecording } from "@/server/recordings";
import { roomService } from "@/server/livekit";
import { z } from "zod";
import { cleanCohostEmails, MAX_COHOST_EMAILS } from "@/lib/emails";

const Patch = z.object({ cohostEmails: z.array(z.string().max(254)).max(MAX_COHOST_EMAILS) });

/** Owner changes the people who become co-hosts when they join (by email) */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  const emails = parsed.success ? cleanCohostEmails(parsed.data.cohostEmails) : null;
  if (!emails) return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  const updated = await db
    .update(schema.meetings)
    .set({ cohostEmails: emails })
    .where(and(eq(schema.meetings.id, id), eq(schema.meetings.ownerId, user.id)))
    .returning({ id: schema.meetings.id });
  if (!updated.length) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await audit("meeting.cohosts", { userId: user.id, meetingId: id, details: { count: emails.length } });
  return NextResponse.json({ ok: true, cohostEmails: emails });
}

/** Owner deletes a meeting (and its recordings). */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const m = await db.query.meetings.findFirst({ where: and(eq(schema.meetings.id, id), eq(schema.meetings.ownerId, user.id)) });
  if (!m) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const recs = await db.select({ id: schema.recordings.id }).from(schema.recordings).where(eq(schema.recordings.meetingId, id));
  for (const r of recs) await deleteRecording(r.id);
  await roomService().deleteRoom(id).catch(() => {});
  await db.delete(schema.meetings).where(eq(schema.meetings.id, id));
  await audit("meeting.delete", { userId: user.id, meetingId: id });
  return NextResponse.json({ ok: true });
}
