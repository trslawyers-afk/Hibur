import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { storage } from "@/server/providers/storage";
import { deleteRecording } from "@/server/recordings";
import { audit } from "@/server/audit";

async function ownRecording(rid: string) {
  if (!/^[0-9a-f-]{36}$/.test(rid)) return null;
  const user = await getCurrentUser();
  if (!user) return null;
  const rec = await db.query.recordings.findFirst({ where: eq(schema.recordings.id, rid) });
  // Recordings are accessible ONLY to the meeting owner
  return rec && rec.ownerId === user.id ? { rec, user } : null;
}

/** Streams the recording (with Range support so the video player can seek). Owner only. */
export async function GET(req: Request, ctx: { params: Promise<{ rid: string }> }) {
  const { rid } = await ctx.params;
  const found = await ownRecording(rid);
  if (!found || found.rec.status !== "ready") return NextResponse.json({ error: "not_found" }, { status: 404 });
  const range = req.headers.get("range") ?? undefined;
  const obj = await storage().getObject(found.rec.storageKey, range);
  const download = new URL(req.url).searchParams.has("download");
  if (download) await audit("recording.download", { userId: found.user.id, meetingId: found.rec.meetingId, details: { recordingId: rid } });
  const headers = new Headers({
    "content-type": obj.contentType ?? "video/mp4",
    "accept-ranges": "bytes",
    "cache-control": "private, no-store",
    "content-disposition": `${download ? "attachment" : "inline"}; filename="recording-${found.rec.meetingId}.mp4"`,
  });
  if (obj.contentLength != null) headers.set("content-length", String(obj.contentLength));
  if (obj.contentRange) headers.set("content-range", obj.contentRange);
  return new Response(obj.body, { status: range && obj.contentRange ? 206 : 200, headers });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ rid: string }> }) {
  const { rid } = await ctx.params;
  const found = await ownRecording(rid);
  if (!found) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await deleteRecording(rid);
  return NextResponse.json({ ok: true });
}
