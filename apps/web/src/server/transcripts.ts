import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { privacy } from "@hibur/config";
import { db, schema } from "@/server/db";
import { audit } from "@/server/audit";
import { limitsForPlan } from "@/lib/limits";

export type EnqueueResult = { ok: true; jobId: string } | { error: "not_found" | "not_ready" | "plan_forbids" | "already_queued" };

/**
 * Queue a recording for transcription + summary. The Python ai-worker
 * (services/ai-worker) picks queued rows from the ai_jobs table.
 */
export async function enqueueTranscription(recordingId: string, opts: { force?: boolean } = {}): Promise<EnqueueResult> {
  const rec = await db.query.recordings.findFirst({ where: eq(schema.recordings.id, recordingId) });
  if (!rec) return { error: "not_found" };
  if (rec.status !== "ready") return { error: "not_ready" };
  const owner = await db.query.users.findFirst({ where: eq(schema.users.id, rec.ownerId) });
  if (!owner) return { error: "not_found" };
  if (!limitsForPlan(owner.plan).transcription) return { error: "plan_forbids" };

  const active = await db.query.aiJobs.findFirst({
    where: and(eq(schema.aiJobs.recordingId, recordingId), inArray(schema.aiJobs.status, ["queued", "running"])),
  });
  if (active) return { error: "already_queued" };
  if (!opts.force) {
    const done = await db.query.transcripts.findFirst({ where: eq(schema.transcripts.recordingId, recordingId) });
    if (done) return { error: "already_queued" };
  }
  const [job] = await db
    .insert(schema.aiJobs)
    .values({ type: "transcribe_summarize", recordingId, language: owner.locale === "en" ? "en" : "he" })
    .returning();
  await audit("transcript.queued", { userId: owner.id, meetingId: rec.meetingId, details: { recordingId, jobId: job.id } });
  return { ok: true, jobId: job.id };
}

/** Latest job per recording, for status display. */
export async function latestJobs(recordingIds: string[]) {
  if (!recordingIds.length) return new Map<string, typeof schema.aiJobs.$inferSelect>();
  const rows = await db
    .select()
    .from(schema.aiJobs)
    .where(inArray(schema.aiJobs.recordingId, recordingIds))
    .orderBy(desc(schema.aiJobs.createdAt));
  const map = new Map<string, typeof schema.aiJobs.$inferSelect>();
  for (const r of rows) if (!map.has(r.recordingId)) map.set(r.recordingId, r);
  return map;
}

/** Owner-only access: returns null for anyone but the meeting owner. */
export async function getOwnTranscript(recordingId: string, userId: string) {
  if (!/^[0-9a-f-]{36}$/.test(recordingId)) return null;
  const rows = await db
    .select({ transcript: schema.transcripts, recording: schema.recordings, title: schema.meetings.title })
    .from(schema.recordings)
    .innerJoin(schema.meetings, eq(schema.meetings.id, schema.recordings.meetingId))
    .leftJoin(schema.transcripts, eq(schema.transcripts.recordingId, schema.recordings.id))
    .where(and(eq(schema.recordings.id, recordingId), eq(schema.recordings.ownerId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function deleteTranscript(recordingId: string, userId: string) {
  await db.delete(schema.transcripts).where(and(eq(schema.transcripts.recordingId, recordingId), eq(schema.transcripts.ownerId, userId)));
  await db.delete(schema.aiJobs).where(eq(schema.aiJobs.recordingId, recordingId));
  await audit("transcript.delete", { userId, details: { recordingId } });
}

/** Retention policy from config/product.config.ts → privacy.transcriptRetentionDays */
export async function applyTranscriptRetention() {
  if (privacy.transcriptRetentionDays == null) return 0;
  const cutoff = new Date(Date.now() - privacy.transcriptRetentionDays * 86400_000);
  const gone = await db.delete(schema.transcripts).where(lt(schema.transcripts.createdAt, cutoff)).returning({ id: schema.transcripts.id });
  return gone.length;
}
