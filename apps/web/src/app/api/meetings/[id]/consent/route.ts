import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/server/db";
import { authParticipant } from "@/server/livekit";

const Body = z.object({ type: z.literal("recording"), granted: z.boolean(), recordingId: z.string().uuid().nullable().optional() });

/** Stores a participant's recording consent (proof of consent for Amendment 13 / GDPR). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const actor = await authParticipant(req, id);
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  await db.insert(schema.consents).values({
    type: parsed.data.type,
    granted: parsed.data.granted,
    meetingId: id,
    recordingId: parsed.data.recordingId ?? null,
    userId: actor.meta.userId ?? null,
    participantIdentity: actor.identity,
    participantName: actor.name,
  });
  return NextResponse.json({ ok: true });
}
