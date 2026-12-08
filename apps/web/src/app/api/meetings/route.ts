import { NextResponse } from "next/server";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { security } from "@hibur/config";
import { db, schema } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { createMeeting } from "@/server/meetings";
import { rateLimit } from "@/server/rate-limit";
import { audit } from "@/server/audit";
import { cleanCohostEmails, MAX_COHOST_EMAILS } from "@/lib/emails";

const Body = z.object({
  title: z.string().trim().min(1).max(120),
  password: z.string().max(100).optional().nullable(),
  waitingRoom: z.boolean().optional(),
  e2ee: z.boolean().optional(),
  scheduledAt: z.string().datetime({ offset: true }).optional().nullable(),
  durationMinutes: z.number().int().min(5).max(24 * 60).optional(),
  recurrence: z.enum(["none", "daily", "weekly", "monthly"]).optional(),
  recurrenceCount: z.number().int().min(2).max(100).optional().nullable(),
  cohostEmails: z.array(z.string().max(254)).max(MAX_COHOST_EMAILS).optional(),
  timezone: z
    .string()
    .max(64)
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    })
    .optional(),
});

export async function POST(req: Request) {
  if (!(await rateLimit("api", security.apiRequestsPerMinute)))
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const d = parsed.data;
  const cohostEmails = cleanCohostEmails(d.cohostEmails ?? []);
  if (!cohostEmails) return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  const meeting = await createMeeting(user, {
    ...d,
    cohostEmails,
    password: d.password || null,
    scheduledAt: d.scheduledAt ? new Date(d.scheduledAt) : null,
  });
  await audit("meeting.create", { userId: user.id, meetingId: meeting.id });
  return NextResponse.json({ id: meeting.id });
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const rows = await db
    .select({ id: schema.meetings.id, title: schema.meetings.title, createdAt: schema.meetings.createdAt })
    .from(schema.meetings)
    .where(eq(schema.meetings.ownerId, user.id))
    .orderBy(desc(schema.meetings.createdAt));
  return NextResponse.json({ meetings: rows });
}
