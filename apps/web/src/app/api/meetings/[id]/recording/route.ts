import { NextResponse } from "next/server";
import { z } from "zod";
import { authParticipant, isModerator } from "@/server/livekit";
import { startRecording, stopRecording } from "@/server/recordings";

const Body = z.object({ action: z.enum(["start", "stop"]) });

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const actor = await authParticipant(req, id);
  if (!isModerator(actor)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const res = parsed.data.action === "start" ? await startRecording(id, actor) : await stopRecording(id, actor);
  if ("error" in res) {
    const status = res.error === "plan_forbids" ? 402 : res.error === "egress_unavailable" ? 503 : 409;
    return NextResponse.json(res, { status });
  }
  return NextResponse.json(res);
}
