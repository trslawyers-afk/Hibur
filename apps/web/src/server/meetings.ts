import { and, eq, isNotNull, lte } from "drizzle-orm";
import { meetingSettings } from "@hibur/config";
import { db, schema } from "@/server/db";
import type { Meeting, User } from "@/server/db/schema";
import { generateMeetingId } from "@/lib/ids";
import { computeEndsAt, decideJoin, limitsForPlan } from "@/lib/limits";
import { hashPassword, verifyPassword } from "@/server/password";
import { createJoinToken, roomService, type Role } from "@/server/livekit";
import { randomBytes } from "node:crypto";
import { env } from "@/server/env";

export async function createMeeting(owner: User, input: { title: string; password?: string | null; scheduledAt?: Date | null }) {
  const id = generateMeetingId(meetingSettings.meetingIdLength);
  const [m] = await db
    .insert(schema.meetings)
    .values({
      id,
      ownerId: owner.id,
      title: input.title,
      passwordHash: input.password ? await hashPassword(input.password) : null,
      scheduledAt: input.scheduledAt ?? null,
    })
    .returning();
  return m;
}

export async function getMeeting(id: string) {
  return db.query.meetings.findFirst({ where: eq(schema.meetings.id, id) });
}

export async function getMeetingWithOwner(id: string) {
  const m = await getMeeting(id);
  if (!m) return null;
  const owner = await db.query.users.findFirst({ where: eq(schema.users.id, m.ownerId) });
  if (!owner) return null;
  return { meeting: m, owner };
}

export type JoinError = "not_found" | "bad_password" | "meeting_full" | "meeting_time_over" | "livekit_unavailable";

export type JoinResult =
  | { ok: true; token: string; serverUrl: string; identity: string; role: Role; endsAt: string | null; title: string }
  | { ok: false; error: JoinError };

export async function joinMeeting(opts: {
  meetingId: string;
  displayName: string;
  password?: string;
  user: User | null;
}): Promise<JoinResult> {
  const found = await getMeetingWithOwner(opts.meetingId);
  if (!found) return { ok: false, error: "not_found" };
  const { meeting, owner } = found;
  const isOwner = opts.user?.id === owner.id;

  if (meeting.passwordHash && !isOwner) {
    if (!opts.password || !(await verifyPassword(meeting.passwordHash, opts.password))) {
      return { ok: false, error: "bad_password" };
    }
  }

  const limits = limitsForPlan(owner.plan);
  const rs = roomService();

  let endsAt = meeting.endsAt;
  let participants = 0;
  try {
    const [room] = await rs.listRooms([meeting.id]);
    if (!room) {
      // A new session of this meeting starts now.
      const startedAt = new Date();
      endsAt = computeEndsAt(limits, startedAt);
      await rs.createRoom({
        name: meeting.id,
        maxParticipants: limits.maxParticipants,
        emptyTimeout: meetingSettings.emptyRoomTimeoutSeconds,
        departureTimeout: 20,
        metadata: JSON.stringify({ endsAt: endsAt?.toISOString() ?? null, title: meeting.title }),
      });
      await db.update(schema.meetings).set({ startedAt, endsAt }).where(eq(schema.meetings.id, meeting.id));
    } else {
      participants = room.numParticipants;
    }
  } catch (e) {
    console.error("LiveKit error", e);
    return { ok: false, error: "livekit_unavailable" };
  }

  const decision = decideJoin({ limits, currentParticipants: participants, endsAt });
  if (!decision.allowed) return { ok: false, error: decision.reason! };

  const role: Role = isOwner ? "host" : "participant";
  const identity = opts.user ? `u_${opts.user.id}_${randomBytes(3).toString("hex")}` : `g_${randomBytes(8).toString("hex")}`;
  const token = await createJoinToken({
    room: meeting.id,
    identity,
    name: opts.displayName,
    meta: { role, userId: opts.user?.id },
  });

  return {
    ok: true,
    token,
    serverUrl: env.NEXT_PUBLIC_LIVEKIT_URL,
    identity,
    role,
    endsAt: endsAt?.toISOString() ?? null,
    title: meeting.title,
  };
}

/** Closes rooms whose plan time is over. Called periodically from instrumentation.ts */
export async function reapExpiredMeetings(now = new Date()): Promise<number> {
  const expired: Meeting[] = await db
    .select()
    .from(schema.meetings)
    .where(and(isNotNull(schema.meetings.endsAt), lte(schema.meetings.endsAt, now)));
  for (const m of expired) {
    try {
      await roomService().deleteRoom(m.id);
    } catch {
      /* room may already be gone */
    }
    await db.update(schema.meetings).set({ startedAt: null, endsAt: null }).where(eq(schema.meetings.id, m.id));
  }
  return expired.length;
}
