import { randomUUID } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import { EncodedFileOutput, EncodedFileType, type WebhookEvent } from "livekit-server-sdk";
import { privacy } from "@hibur/config";
import { db, schema } from "@/server/db";
import { audit } from "@/server/audit";
import { egress, getRoomMeta, patchRoomMeta, type AuthedParticipant } from "@/server/livekit";
import { getMeetingWithOwner } from "@/server/meetings";
import { limitsForPlan } from "@/lib/limits";
import { storage } from "@/server/providers/storage";
import { env } from "@/server/env";

export type RecordingError = "not_found" | "plan_forbids" | "already_recording" | "not_recording" | "egress_unavailable";

/**
 * With no recording storage (the free hosted setup), the host's own browser records the meeting
 * and saves the file on their computer. The server only tells everyone that it is recording,
 * so each participant is asked to agree, exactly as with a cloud recording.
 */
async function startLocalRecording(meetingId: string, ownerId: string, actor: AuthedParticipant) {
  const meta = await getRoomMeta(meetingId);
  if (meta.recording) return { error: "already_recording" as const };
  const id = randomUUID();
  await patchRoomMeta(meetingId, { recording: true, recordingId: id, recordingLocal: true });
  await audit("recording.start", { userId: ownerId, meetingId, details: { by: actor.identity, recordingId: id, local: true } });
  return { id, local: true };
}

export async function startRecording(
  meetingId: string,
  actor: AuthedParticipant,
): Promise<{ id: string; local?: boolean } | { error: RecordingError }> {
  const found = await getMeetingWithOwner(meetingId);
  if (!found) return { error: "not_found" };
  if (!limitsForPlan(found.owner.plan).recording) return { error: "plan_forbids" };
  // No cloud storage, or an encrypted meeting the cloud recorder cannot see: record on the host's device
  if (env.STORAGE_PROVIDER === "none" || found.meeting.e2ee) return startLocalRecording(meetingId, found.owner.id, actor);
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
  if (!active) {
    const meta = await getRoomMeta(meetingId).catch(() => null);
    if (!meta?.recording || !meta.recordingLocal) return { error: "not_recording" };
    await patchRoomMeta(meetingId, { recording: false, recordingId: null, recordingLocal: false });
    await audit("recording.stop", { meetingId, details: { by: actor.identity, recordingId: meta.recordingId, local: true } });
    return { ok: true };
  }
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
    if (ok) {
      // Stage 3: automatically transcribe + summarize if the owner's plan includes it
      const rec = await db.query.recordings.findFirst({ where: eq(schema.recordings.egressId, info.egressId) });
      if (rec) {
        const { enqueueTranscription } = await import("@/server/transcripts");
        await enqueueTranscription(rec.id).catch((e) => console.error("enqueue transcription", e));
      }
    }
  }
}

export async function deleteRecording(id: string) {
  const rec = await db.query.recordings.findFirst({ where: eq(schema.recordings.id, id) });
  if (!rec) return;
  await storage().deleteObject(rec.storageKey).catch((e) => console.warn("storage delete", e));
  await db.delete(schema.recordings).where(eq(schema.recordings.id, id));
  await audit("recording.delete", { userId: rec.ownerId, meetingId: rec.meetingId, details: { recordingId: id } });
}

/**
 * Retention policy from config/product.config.ts → privacy.recordingRetentionDays.
 * Deletes the video file but keeps the row (status "expired") so the transcript,
 * which has its own retention (privacy.transcriptRetentionDays), stays available.
 * Rows with neither video nor transcript are removed entirely.
 */
export async function applyRecordingRetention() {
  if (privacy.recordingRetentionDays == null) return 0;
  const cutoff = new Date(Date.now() - privacy.recordingRetentionDays * 86400_000);
  const old = await db
    .select({ id: schema.recordings.id, storageKey: schema.recordings.storageKey, ownerId: schema.recordings.ownerId, status: schema.recordings.status })
    .from(schema.recordings)
    .where(lt(schema.recordings.startedAt, cutoff));
  let n = 0;
  for (const r of old) {
    const hasTranscript = await db.query.transcripts.findFirst({ where: eq(schema.transcripts.recordingId, r.id) });
    if (!hasTranscript) {
      await deleteRecording(r.id);
      n++;
    } else if (r.status !== "expired") {
      await storage().deleteObject(r.storageKey).catch((e) => console.warn("storage delete", e));
      await db.update(schema.recordings).set({ status: "expired" }).where(eq(schema.recordings.id, r.id));
      await audit("recording.expired", { userId: r.ownerId, details: { recordingId: r.id } });
      n++;
    }
  }
  return n;
}
