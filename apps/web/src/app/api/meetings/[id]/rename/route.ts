import { NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/server/audit";
import { authParticipant, isModerator, parseParticipantMeta, roomService } from "@/server/livekit";
import { rateLimit } from "@/server/rate-limit";

const Body = z.object({ name: z.string().trim().min(1).max(60), identity: z.string().max(100).optional() });

/**
 * Change a display name during the meeting. Everyone may rename themselves;
 * a host or co-host may also rename other participants (but not the host).
 * Names are set by the server because participants cannot edit their own details.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const actor = await authParticipant(req, id, { allowBreakout: true });
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  if (!(await rateLimit(`rename:${actor.room}:${actor.identity}`, 10))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const target = parsed.data.identity ?? actor.identity;
  const rs = roomService();
  if (target !== actor.identity) {
    if (!isModerator(actor)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    try {
      const p = await rs.getParticipant(actor.room, target);
      if (parseParticipantMeta(p.metadata).role === "host") return NextResponse.json({ error: "forbidden" }, { status: 403 });
    } catch {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
  }
  try {
    await rs.updateParticipant(actor.room, target, { name: parsed.data.name });
  } catch {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  await audit("meeting.rename", { meetingId: id, details: { actor: actor.identity, target } });
  return NextResponse.json({ ok: true });
}
