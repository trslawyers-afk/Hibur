import { NextResponse } from "next/server";
import { z } from "zod";
import { authParticipant, isModerator } from "@/server/livekit";
import { startRecording, stopRecording } from "@/server/recordings";

const Body = z.object({ action: z.enum(["start", "stop"]) });

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  // Stopping is also allowed right after leaving: a host recording on their own computer
  // saves the file as they leave, and the "recording" notice must go away for everyone else.
  const actor = await authParticipant(req, id, { trustToken: parsed.data.action === "stop" });
  if (!isModerator(actor)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const res = parsed.data.action === "start" ? await startRecording(id, actor) : await stopRecording(id, actor);
  if ("error" in res) {
    const status = res.error === "plan_forbids" ? 402 : res.error === "egress_unavailable" ? 503 : 409;
    return NextResponse.json(res, { status });
  }
  return NextResponse.json(res);
}
