import { NextResponse } from "next/server";
import { z } from "zod";
import { authParticipant, getRoomMeta } from "@/server/livekit";
import { appendNoteLine } from "@/server/notes";
import { rateLimit } from "@/server/rate-limit";
import { MAX_NOTE_LINE } from "@/lib/notes";

const Body = z.object({ x: z.string().min(1).max(MAX_NOTE_LINE * 2) });

/**
 * A participant's browser sends each final line of its own captions here while the host saves
 * the transcript. The speaker's name comes from the video server, not from the request.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const actor = await authParticipant(req, id);
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  if (!(await rateLimit(`notes:${id}:${actor.identity}`, 90))) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const meta = await getRoomMeta(id);
  if (!meta.captions || !meta.notesId) return NextResponse.json({ error: "not_saving" }, { status: 409 });
  const ok = await appendNoteLine(meta.notesId, id, actor.name, parsed.data.x);
  return NextResponse.json({ ok }, { status: ok ? 200 : 409 });
}
