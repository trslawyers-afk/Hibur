import { after, NextResponse } from "next/server";
import { z } from "zod";
import { authParticipant } from "@/server/livekit";
import {
  assignBreakout,
  closeBreakouts,
  deleteClosedBreakouts,
  joinBreakout,
  openBreakouts,
  returnToMain,
  type BreakoutError,
} from "@/server/breakout";

const RoomDef = z.object({ id: z.string().max(2), name: z.string().max(40) });
const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("open"),
    rooms: z.array(RoomDef).min(1).max(20),
    assign: z.record(z.string().max(100), z.string().max(2)),
  }),
  z.object({ action: z.literal("assign"), identity: z.string().max(100), roomId: z.string().max(2).nullable() }),
  z.object({ action: z.literal("close") }),
  z.object({ action: z.literal("join"), roomId: z.string().max(2).nullable().optional() }),
  z.object({ action: z.literal("main") }),
]);

const STATUS: Record<BreakoutError, number> = { forbidden: 403, not_active: 409, not_assigned: 409, ended: 410, invalid: 400 };
const fail = (e: BreakoutError) => NextResponse.json({ error: e }, { status: STATUS[e] });

/** Breakout rooms: open / assign / close (hosts), join / return to main (everyone) */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const a = parsed.data;
  // Returning to the main room must work even after the breakout room was deleted
  const actor = await authParticipant(req, id, { allowBreakout: true, trustToken: a.action === "main" });
  if (!actor) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  switch (a.action) {
    case "open": {
      const err = await openBreakouts(id, actor, a.rooms, a.assign);
      return err ? fail(err) : NextResponse.json({ ok: true });
    }
    case "assign": {
      const err = await assignBreakout(id, actor, a.identity, a.roomId);
      return err ? fail(err) : NextResponse.json({ ok: true });
    }
    case "close": {
      const err = await closeBreakouts(id, actor);
      if (err) return fail(err);
      // Everyone moves back within a few seconds; then remove whatever is left
      after(async () => {
        await new Promise((r) => setTimeout(r, 30_000));
        await deleteClosedBreakouts(id);
      });
      return NextResponse.json({ ok: true });
    }
    case "join": {
      const r = await joinBreakout(id, actor, a.roomId ?? null);
      return typeof r === "string" ? fail(r) : NextResponse.json(r);
    }
    case "main": {
      const r = await returnToMain(id, actor);
      return typeof r === "string" ? fail(r) : NextResponse.json(r);
    }
  }
}
