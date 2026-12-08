import { NextResponse } from "next/server";
import { z } from "zod";
import { authParticipant, isModerator } from "@/server/livekit";
import { decideJoinRequest, listPendingRequests } from "@/server/meetings";
import { audit } from "@/server/audit";

/** Host/co-host: list people in the waiting room */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const actor = await authParticipant(req, id, { allowBreakout: true });
  if (!isModerator(actor)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return NextResponse.json({ requests: await listPendingRequests(id) });
}

const Body = z.object({ requestId: z.union([z.literal("all"), z.string().uuid()]), approve: z.boolean() });

/** Host/co-host: admit or deny */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const actor = await authParticipant(req, id, { allowBreakout: true });
  if (!isModerator(actor)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const n = await decideJoinRequest(id, parsed.data.requestId, parsed.data.approve);
  await audit(parsed.data.approve ? "waiting_room.admit" : "waiting_room.deny", {
    meetingId: id,
    details: { by: actor.identity, requestId: parsed.data.requestId, count: n },
  });
  return NextResponse.json({ updated: n });
}
