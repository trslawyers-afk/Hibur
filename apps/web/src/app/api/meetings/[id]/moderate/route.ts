import { NextResponse } from "next/server";
import { z } from "zod";
import { authParticipant } from "@/server/livekit";
import { moderate } from "@/server/moderation";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("mute"), identity: z.string().max(100) }),
  z.object({ action: z.literal("mute_all") }),
  z.object({ action: z.literal("remove"), identity: z.string().max(100) }),
  z.object({ action: z.literal("make_cohost"), identity: z.string().max(100) }),
  z.object({ action: z.literal("remove_cohost"), identity: z.string().max(100) }),
  z.object({ action: z.literal("set_waiting_room"), enabled: z.boolean() }),
  z.object({ action: z.literal("set_captions"), enabled: z.boolean() }),
  z.object({ action: z.literal("end_meeting") }),
]);

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const parsedEarly = Body.safeParse(await req.clone().json().catch(() => null));
  // Captions can also be switched inside a breakout room; everything else acts on the main room
  const allowBreakout = parsedEarly.success && parsedEarly.data.action === "set_captions";
  const actor = await authParticipant(req, id, { allowBreakout });
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const err = await moderate(id, actor, parsed.data);
  if (err) return NextResponse.json({ error: err }, { status: err === "not_found" ? 404 : 403 });
  return NextResponse.json({ ok: true });
}
