import { NextResponse } from "next/server";
import { z } from "zod";
import { security } from "@hibur/config";
import { getCurrentUser } from "@/server/session";
import { joinMeeting } from "@/server/meetings";
import { rateLimit } from "@/server/rate-limit";
import { isValidMeetingId } from "@/lib/ids";

const Body = z.object({
  name: z.string().trim().min(1).max(60),
  password: z.string().max(100).optional(),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await rateLimit("join", security.joinRequestsPerMinute)))
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const { id } = await ctx.params;
  if (!isValidMeetingId(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });

  const user = await getCurrentUser();
  const result = await joinMeeting({
    meetingId: id,
    displayName: parsed.data.name,
    password: parsed.data.password,
    user,
  });
  if (!result.ok) {
    const status = { not_found: 404, bad_password: 403, meeting_full: 409, meeting_time_over: 410, livekit_unavailable: 503, denied: 403, expired: 410, locked: 423 }[result.error];
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json(result);
}
