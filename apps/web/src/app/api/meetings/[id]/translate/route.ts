import { NextResponse } from "next/server";
import { z } from "zod";
import { authParticipant, getRoomMeta } from "@/server/livekit";
import { translateLine, translationConfigured } from "@/server/translate";
import { CAPTION_LANGUAGES } from "@/lib/languages";

const Body = z.object({
  text: z.string().trim().min(1).max(600),
  to: z.string().refine((l) => l in CAPTION_LANGUAGES),
});

/** A participant reads the captions in their own language: one finished line → translation */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!translationConfigured()) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const actor = await authParticipant(req, id, { allowBreakout: true });
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const meta = await getRoomMeta(actor.room).catch(() => null);
  if (!meta?.captions) return NextResponse.json({ error: "captions_off" }, { status: 409 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  try {
    return NextResponse.json({ text: await translateLine(parsed.data.text, parsed.data.to) });
  } catch (e) {
    console.warn("translation failed", (e as Error).message);
    return NextResponse.json({ error: "failed" }, { status: 502 });
  }
}
