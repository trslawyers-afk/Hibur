import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { audit } from "@/server/audit";
import { storage } from "@/server/providers/storage";
import { roomService } from "@/server/livekit";

/**
 * Right of access / data portability (Privacy Protection Law Amendment 13, GDPR art. 15 & 20):
 * everything we hold about the user, as JSON. Secrets (password hashes) are never included.
 */
export async function exportAccount(userId: string) {
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
  if (!user) return null;
  const meetings = await db.select().from(schema.meetings).where(eq(schema.meetings.ownerId, userId));
  const recordings = await db.select().from(schema.recordings).where(eq(schema.recordings.ownerId, userId));
  const transcripts = await db.select().from(schema.transcripts).where(eq(schema.transcripts.ownerId, userId));
  const consents = await db.select().from(schema.consents).where(eq(schema.consents.userId, userId));
  const subscriptions = await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, userId));
  const auditLog = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.userId, userId));
  await audit("account.export", { userId });
  return {
    exportedAt: new Date().toISOString(),
    account: { id: user.id, email: user.email, name: user.name, plan: user.plan, locale: user.locale, createdAt: user.createdAt },
    meetings: meetings.map(({ passwordHash, ...m }) => ({ ...m, hasPassword: passwordHash != null })),
    recordings: recordings.map((r) => ({
      id: r.id,
      meetingId: r.meetingId,
      status: r.status,
      startedAt: r.startedAt,
      endedAt: r.endedAt,
      durationSeconds: r.durationSeconds,
      sizeBytes: r.sizeBytes,
      note: "The video file itself can be downloaded from the recordings page.",
    })),
    transcripts,
    consents,
    subscriptions,
    auditLog,
  };
}

/**
 * Right to erasure: deletes the account and everything it owns — meetings, recording files in
 * storage, transcripts, summaries, subscriptions. Audit entries are kept for accountability but
 * anonymised (user id and identifying details removed).
 */
export async function deleteAccount(userId: string) {
  const recordings = await db
    .select({ storageKey: schema.recordings.storageKey })
    .from(schema.recordings)
    .where(eq(schema.recordings.ownerId, userId));
  for (const r of recordings) await storage().deleteObject(r.storageKey).catch((e) => console.warn("storage delete", e));

  // Close any live rooms of the user's meetings
  const meetings = await db.select({ id: schema.meetings.id }).from(schema.meetings).where(eq(schema.meetings.ownerId, userId));
  for (const m of meetings) await roomService().deleteRoom(m.id).catch(() => {});

  await db.transaction(async (tx) => {
    // Consents and audit entries have no FK; anonymise those that point at this user or their meetings
    await tx.update(schema.consents).set({ userId: null, participantName: null }).where(eq(schema.consents.userId, userId));
    await tx.update(schema.auditLogs).set({ userId: null, details: null }).where(eq(schema.auditLogs.userId, userId));
    if (meetings.length) {
      const ids = meetings.map((m) => m.id);
      await tx.update(schema.consents).set({ participantName: null, participantIdentity: null }).where(inArray(schema.consents.meetingId, ids));
      await tx.update(schema.auditLogs).set({ details: null }).where(inArray(schema.auditLogs.meetingId, ids));
    }
    // Cascades: meetings → recordings → transcripts / ai_jobs, cohosts, subscriptions, payment sessions
    await tx.delete(schema.users).where(eq(schema.users.id, userId));
  });
  await audit("account.deleted", { details: { recordings: recordings.length, meetings: meetings.length } });
}
