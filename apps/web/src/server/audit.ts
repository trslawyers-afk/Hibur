import { db, schema } from "@/server/db";

export async function audit(action: string, opts: { userId?: string | null; meetingId?: string; details?: unknown } = {}) {
  try {
    await db.insert(schema.auditLogs).values({
      action,
      userId: opts.userId ?? null,
      meetingId: opts.meetingId,
      details: opts.details ?? null,
    });
  } catch (e) {
    console.error("audit failed", e);
  }
}
