import { and, eq, lt } from "drizzle-orm";
import { EncodedFileOutput, EncodedFileType, type WebhookEvent } from "livekit-server-sdk";
import { privacy } from "@hibur/config";
import { db, schema } from "@/server/db";
import { audit } from "@/server/audit";
import { egress, patchRoomMeta, type AuthedParticipant } from "@/server/livekit";
import { getMeetingWithOwner } from "@/server/meetings";
import { limitsForPlan } from "@/lib/limits";
import { storage } from "@/server/providers/storage";

export type RecordingError = "not_found" | "plan_forbids" | "already_recording" | "not_recording" | "egress_unavailable";

export async function startRecording(meetingId: string, actor: AuthedParticipant): Promise<{ id: string } | { error: RecordingError }> {
  const found = await getMeetingWithOwner(meetingId);
  if (!found) return { error: "not_found" };
  if (!limitsForPlan(found.owner.plan).recording) return { error: "plan_forbids" };
  const active = await db.query.recordings.findFirst({
    where: and(eq(schema.recordings.meetingId, meetingId), eq(schema.recordings.status, "recording")),
  });
  if (active) return { error: "already_recording" };

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const key = `recordings/${meetingId}/${stamp}.mp4`;
  try {
    const output = new EncodedFileOutput({
      fileType: EncodedFileType.MP4,
      filepath: key,
      output: { case: "s3", value: storage().egressUpload() },
    });
    const info = await egress().startRoomCompositeEgress(meetingId, output, { layout: "grid" });
    const [rec] = await db
      .insert(schema.recordings)
      .values({ meetingId, ownerId: found.owner.id, egressId: info.egressId, storageKey: key, startedBy: actor.identity })
      .returning();
    await patchRoomMeta(meetingId, { recording: true, recordingId: rec.id });
    await audit("recording.start", { userId: found.owner.id, meetingId, details: { by: actor.identity, recordingId: rec.id } });
    return { id: rec.id };
  } catch (e) {
    console.error("egress start failed", e);
    return { error: "egress_unavailable" };
  }
}

export async function stopRecording(meetingId: string, actor: AuthedParticipant): Promise<{ ok: true } | { error: RecordingError }> {
  const active = await db.query.recordings.findFirst({
    where: and(eq(schema.recordings.meetingId, meetingId), eq(schema.recordings.status, "recording")),
  });
  if (!active) return { error: "not_recording" };
  try {
    await egress().stopEgress(active.egressId);
  } catch (e) {
    console.warn("stopEgress", e);
  }
  await db.update(schema.recordings).set({ status: "processing" }).where(eq(schema.recordings.id, active.id));
  await patchRoomMeta(meetingId, { recording: false, recordingId: null }).catch(() => {});
  await audit("recording.stop", { meetingId, details: { by: actor.identity, recordingId: active.id } });
  return { ok: true };
}

/** LiveKit webhook: egress finished → mark recording ready/failed with its size and duration. */
export async function handleEgressEvent(ev: WebhookEvent) {
  const info = ev.egressInfo;
  if (!info) return;
  if (ev.event === "egress_ended") {
    const file = info.fileResults?.[0];
    const ok = !info.error && !!file && Number(file.size) > 0;
    await db
      .update(schema.recordings)
      .set({
        status: ok ? "ready" : "failed",
        sizeBytes: file ? Number(file.size) : null,
        durationSeconds: file ? Math.round(Number(file.duration) / 1e9) : null,
        endedAt: new Date(),
      })
      .where(eq(schema.recordings.egressId, info.egressId));
    await patchRoomMeta(info.roomName, { recording: false, recordingId: null }).catch(() => {});
  }
}

export async function deleteRecording(id: string) {
  const rec = await db.query.recordings.findFirst({ where: eq(schema.recordings.id, id) });
  if (!rec) return;
  await storage().deleteObject(rec.storageKey).catch((e) => console.warn("storage delete", e));
  await db.delete(schema.recordings).where(eq(schema.recordings.id, id));
  await audit("recording.delete", { userId: rec.ownerId, meetingId: rec.meetingId, details: { recordingId: id } });
}

/** Retention policy from config/product.config.ts → privacy.recordingRetentionDays */
export async function applyRecordingRetention() {
  if (privacy.recordingRetentionDays == null) return 0;
  const cutoff = new Date(Date.now() - privacy.recordingRetentionDays * 86400_000);
  const old = await db.select({ id: schema.recordings.id }).from(schema.recordings).where(lt(schema.recordings.startedAt, cutoff));
  for (const r of old) await deleteRecording(r.id);
  return old.length;
}
