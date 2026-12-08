import { NextResponse } from "next/server";
import { z } from "zod";
import { authParticipant, isModerator, roomService } from "@/server/livekit";

const Body = z.object({ raised: z.boolean(), identity: z.string().max(100).optional() });

/**
 * Raise / lower a hand. Stored as a participant attribute that only the server can set
 * (participants cannot change their own attributes), so everyone sees it, including late joiners.
 * A host or co-host may lower someone else's hand.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const actor = await authParticipant(req, id, { allowBreakout: true });
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const target = parsed.data.identity ?? actor.identity;
  if (target !== actor.identity && (!isModerator(actor) || parsed.data.raised)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  try {
    await roomService().updateParticipant(actor.room, target, {
      attributes: { hand: parsed.data.raised ? String(Date.now()) : "" },
    });
  } catch {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
