export async function registerNode() {
  const g = globalThis as unknown as { hiburStarted?: boolean };
  if (g.hiburStarted) return;
  g.hiburStarted = true;

  // 1) Apply database migrations (idempotent) so `docker compose up` needs no manual step.
  const path = await import("node:path");
  const { migrate } = await import("drizzle-orm/postgres-js/migrator");
  const { db } = await import("@/server/db");
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
      console.log("✓ database ready");
      break;
    } catch (e) {
      if (attempt === 30) {
        console.error("database migration failed", e);
        break;
      }
      console.log(`waiting for database (${attempt})…`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  // 2) Make sure the recordings bucket exists (MinIO / S3)
  const { storage } = await import("@/server/providers/storage");
  storage()
    .ensureReady()
    .then(() => console.log("✓ storage ready"))
    .catch((e) => console.warn("storage not ready (recording will fail until it is):", e?.message ?? e));

  // Reminder emails for meetings clients booked (a day and an hour before)
  const { sendBookingReminders } = await import("@/server/booking");
  setInterval(() => {
    sendBookingReminders().catch((e) => console.error("booking reminders failed", e));
  }, 5 * 60_000);

  // Meeting notes: summarize and email notes of meetings that went quiet
  const { finalizeStaleNotes, applyNotesRetention } = await import("@/server/notes");
  setInterval(() => {
    finalizeStaleNotes().catch((e) => console.error("notes finalize failed", e));
  }, 120_000);
  setInterval(() => {
    applyNotesRetention().catch((e) => console.error("notes retention failed", e));
  }, 6 * 3600_000);

  // 3) Periodically close meetings that reached their plan time limit.
  const { reapExpiredMeetings } = await import("@/server/meetings");
  setInterval(() => {
    reapExpiredMeetings().catch((e) => console.error("reaper failed", e));
  }, 20_000);

  // 4) Privacy retention: delete old recordings (config: privacy.recordingRetentionDays)
  const { applyRecordingRetention } = await import("@/server/recordings");
  const { applyTranscriptRetention } = await import("@/server/transcripts");
  setInterval(() => {
    applyRecordingRetention().catch((e) => console.error("retention failed", e));
    applyTranscriptRetention().catch((e) => console.error("transcript retention failed", e));
  }, 60 * 60_000);
}
