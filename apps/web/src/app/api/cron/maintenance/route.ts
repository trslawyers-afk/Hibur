import { NextResponse } from "next/server";
import { reapExpiredMeetings } from "@/server/meetings";
import { applyRecordingRetention } from "@/server/recordings";
import { applyTranscriptRetention } from "@/server/transcripts";
import { applyNotesRetention, finalizeStaleNotes } from "@/server/notes";

/**
 * Periodic jobs for serverless hosting (Vercel Cron, see vercel.json). In Docker the same jobs
 * run on timers inside the server (src/instrumentation-node.ts).
 * Vercel sends "Authorization: Bearer $CRON_SECRET" when CRON_SECRET is set.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const closed = await reapExpiredMeetings();
  await applyRecordingRetention().catch((e) => console.error("retention failed", e));
  await applyTranscriptRetention().catch((e) => console.error("transcript retention failed", e));
  const notes = await finalizeStaleNotes().catch((e) => (console.error("notes finalize failed", e), 0));
  await applyNotesRetention().catch((e) => console.error("notes retention failed", e));
  return NextResponse.json({ ok: true, closed, notes });
}
