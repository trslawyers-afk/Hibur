import { NextResponse } from "next/server";
import { security } from "@hibur/config";
import { getCurrentUser } from "@/server/session";
import { rateLimit } from "@/server/rate-limit";
import { enqueueTranscription, getOwnTranscript } from "@/server/transcripts";

/** (Re)queue transcription + summary for a recording. Owner only; plan must include transcription. */
export async function POST(_req: Request, ctx: { params: Promise<{ rid: string }> }) {
  if (!(await rateLimit("api", security.apiRequestsPerMinute))) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const { rid } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const own = await getOwnTranscript(rid, user.id);
  if (!own) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const r = await enqueueTranscription(rid, { force: true });
  if ("error" in r) {
    const status = { not_found: 404, not_ready: 409, plan_forbids: 403, already_queued: 409 }[r.error];
    return NextResponse.json({ error: r.error }, { status });
  }
  return NextResponse.json(r);
}
