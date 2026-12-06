import { NextResponse } from "next/server";
import { getMeetingWithOwner } from "@/server/meetings";
import { meetingIcs } from "@/server/invites";
import { isValidMeetingId } from "@/lib/ids";

/** Calendar file for a meeting. Anyone with the (unguessable) link may add it to their calendar. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const found = isValidMeetingId(id) ? await getMeetingWithOwner(id) : null;
  if (!found) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return new Response(meetingIcs(found.meeting, found.owner), {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="meeting-${id}.ics"`,
    },
  });
}
