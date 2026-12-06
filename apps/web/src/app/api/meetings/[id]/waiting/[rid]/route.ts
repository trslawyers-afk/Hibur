import { NextResponse } from "next/server";
import { z } from "zod";
import { checkJoinRequest } from "@/server/meetings";
import { rateLimit } from "@/server/rate-limit";

const Body = z.object({ secret: z.string().min(10).max(200) });

/** Polled by a guest waiting in the waiting room. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string; rid: string }> }) {
  if (!(await rateLimit("poll", 120))) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const { id, rid } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !/^[0-9a-f-]{36}$/.test(rid)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const res = await checkJoinRequest(id, rid, parsed.data.secret);
  if (!res) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(res);
}
