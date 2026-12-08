import { NextResponse } from "next/server";
import { authParticipant, getRoomMeta } from "@/server/livekit";
import { sttConfigured, transcribeClip } from "@/server/stt";

const MAX_BYTES = 1_000_000; // about 30 seconds of 16 kHz speech

/**
 * Captions for phones: a short clip of my own speech (WAV) → text.
 * Only while the host has captions on in my room.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!sttConfigured()) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const actor = await authParticipant(req, id, { allowBreakout: true });
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const meta = await getRoomMeta(actor.room).catch(() => null);
  if (!meta?.captions) return NextResponse.json({ error: "captions_off" }, { status: 409 });
  const body = Buffer.from(await req.arrayBuffer());
  if (body.length < 44 || body.length > MAX_BYTES || body.toString("ascii", 0, 4) !== "RIFF") {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const locale = new URL(req.url).searchParams.get("lang") === "en" ? "en" : "he";
  try {
    return NextResponse.json({ text: await transcribeClip(body, locale) });
  } catch (e) {
    console.warn("speech-to-text failed", e);
    return NextResponse.json({ error: "failed" }, { status: 502 });
  }
}
