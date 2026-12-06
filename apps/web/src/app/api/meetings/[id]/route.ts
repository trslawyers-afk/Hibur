import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { audit } from "@/server/audit";
import { deleteRecording } from "@/server/recordings";
import { roomService } from "@/server/livekit";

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
