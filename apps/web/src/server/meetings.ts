import { and, eq, isNotNull, lte } from "drizzle-orm";
import { meetingSettings } from "@hibur/config";
import { db, schema } from "@/server/db";
import type { Meeting, User } from "@/server/db/schema";
import { generateMeetingId } from "@/lib/ids";
import { computeEndsAt, decideJoin, limitsForPlan } from "@/lib/limits";
import { hashPassword, verifyPassword } from "@/server/password";
import { createJoinToken, deleteBreakoutRooms, getRoomMeta, livekitConfigured, roomService, type Role } from "@/server/livekit";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "@/server/env";
import { sttConfigured } from "@/server/stt";
import { translationConfigured } from "@/server/translate";

export interface MeetingInput {
  title: string;
  password?: string | null;
  waitingRoom?: boolean;
  /** End-to-end encrypted video and sound */
  e2ee?: boolean;
  scheduledAt?: Date | null;
  durationMinutes?: number;
  recurrence?: "none" | "daily" | "weekly" | "monthly";
  recurrenceCount?: number | null;
  timezone?: string;
  /** Already cleaned (lower case, valid) */
  cohostEmails?: string[];
}

export async function createMeeting(owner: User, input: MeetingInput) {
  const id = generateMeetingId(meetingSettings.meetingIdLength);
  const [m] = await db
    .insert(schema.meetings)
    .values({
      id,
      ownerId: owner.id,
      title: input.title,
      passwordHash: input.password ? await hashPassword(input.password) : null,
      waitingRoom: input.waitingRoom ?? false,
      e2ee: !!input.e2ee,
      e2eeKey: input.e2ee ? newE2eeKey() : null,
      scheduledAt: input.scheduledAt ?? null,
      durationMinutes: input.durationMinutes ?? 60,
      recurrence: input.recurrence ?? "none",
      recurrenceCount: input.recurrence && input.recurrence !== "none" ? (input.recurrenceCount ?? 10) : null,
      timezone: input.timezone ?? "Asia/Jerusalem",
      cohostEmails: input.cohostEmails ?? [],
    })
    .returning();
  return m;
}

/** A fresh random key for an end-to-end encrypted meeting */
export function newE2eeKey() {
  return randomBytes(32).toString("base64url");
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

export type JoinError =
  | "not_found"
  | "bad_password"
  | "meeting_full"
  | "meeting_time_over"
  | "livekit_unavailable"
  | "denied"
  | "expired"
  | "locked";

export interface JoinInfo {
  token: string;
  serverUrl: string;
  identity: string;
  role: Role;
  endsAt: string | null;
  title: string;
  recordingAvailable: boolean;
  /** End-to-end encryption key of this meeting (only when it is encrypted) */
  e2eeKey?: string | null;
  /** Phones can get captions through the server's speech-to-text */
  serverCaptions: boolean;
  /** Captions can be translated into each viewer's language */
  translation: boolean;
}

export type JoinResult =
  | ({ ok: true; waiting?: false } & JoinInfo)
  | { ok: true; waiting: true; requestId: string; secret: string; title: string }
  | { ok: false; error: JoinError };

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const WAITING_REQUEST_TTL_MS = 30 * 60_000;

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

  let role: Role = "participant";
  if (isOwner) role = "host";
  else if (opts.user) {
    // Co-hosts: named by email when the meeting was set up, or made co-host during an earlier session
    if (meeting.cohostEmails.includes(opts.user.email.toLowerCase())) role = "cohost";
    else {
      const co = await db.query.meetingCohosts.findFirst({
        where: and(eq(schema.meetingCohosts.meetingId, meeting.id), eq(schema.meetingCohosts.userId, opts.user.id)),
      });
      if (co) role = "cohost";
    }
  }

  // A locked meeting takes no one new, except its hosts
  if (role === "participant") {
    const live = await getRoomMeta(meeting.id).catch(() => null);
    if (live?.locked) return { ok: false, error: "locked" };
  }

  // Waiting room: ordinary participants wait for a host/co-host to admit them.
  if (role === "participant" && meeting.waitingRoom) {
    const secret = randomBytes(24).toString("base64url");
    const [req] = await db
      .insert(schema.joinRequests)
      .values({ meetingId: meeting.id, name: opts.displayName, userId: opts.user?.id ?? null, secretHash: sha256(secret) })
      .returning();
    return { ok: true, waiting: true, requestId: req.id, secret, title: meeting.title };
  }

  return admit({ meeting, owner, displayName: opts.displayName, role, userId: opts.user?.id });
}

/** Creates/joins the LiveKit session, enforces plan limits and issues a token. */
async function admit(opts: { meeting: Meeting; owner: User; displayName: string; role: Role; userId?: string }): Promise<JoinResult> {
  const { meeting, owner } = opts;
  if (!livekitConfigured()) return { ok: false, error: "livekit_unavailable" };
  const limits = limitsForPlan(owner.plan);
  const rs = roomService();
  // Serverless hosting has no background timer: close timed-out meetings whenever someone joins
  if (process.env.VERCEL) await reapExpiredMeetingsThrottled();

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
        metadata: JSON.stringify({
          endsAt: endsAt?.toISOString() ?? null,
          title: meeting.title,
          waitingRoom: meeting.waitingRoom,
          recording: false,
        }),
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

  const identity = opts.userId ? `u_${opts.userId}_${randomBytes(3).toString("hex")}` : `g_${randomBytes(8).toString("hex")}`;
  const token = await createJoinToken({
    room: meeting.id,
    identity,
    name: opts.displayName,
    meta: { role: opts.role, userId: opts.userId },
  });

  return {
    ok: true,
    token,
    serverUrl: env.NEXT_PUBLIC_LIVEKIT_URL,
    identity,
    role: opts.role,
    endsAt: endsAt?.toISOString() ?? null,
    title: meeting.title,
    // The cloud recorder cannot see an encrypted meeting: the host records on their own device
    recordingAvailable: env.STORAGE_PROVIDER !== "none" && !meeting.e2ee,
    e2eeKey: meeting.e2ee ? meeting.e2eeKey : null,
    serverCaptions: sttConfigured(),
    translation: translationConfigured(),
  };
}

export type WaitingStatus = { status: "pending" } | { status: "admitted"; info: JoinInfo } | { status: "denied" | "expired" } | { status: "error"; error: JoinError };

/** Polled by a waiting guest. Returns a token once a host approved the request (exactly once). */
export async function checkJoinRequest(meetingId: string, requestId: string, secret: string): Promise<WaitingStatus | null> {
  const req = await db.query.joinRequests.findFirst({
    where: and(eq(schema.joinRequests.id, requestId), eq(schema.joinRequests.meetingId, meetingId)),
  });
  if (!req) return null;
  const a = Buffer.from(req.secretHash);
  const b = Buffer.from(sha256(secret));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  if (req.status === "denied") return { status: "denied" };
  if (req.status === "admitted") return { status: "expired" };
  if (req.status === "pending") {
    if (Date.now() - req.createdAt.getTime() > WAITING_REQUEST_TTL_MS) return { status: "expired" };
    return { status: "pending" };
  }
  // approved → issue the token once
  const claimed = await db
    .update(schema.joinRequests)
    .set({ status: "admitted" })
    .where(and(eq(schema.joinRequests.id, req.id), eq(schema.joinRequests.status, "approved")))
    .returning();
  if (claimed.length === 0) return { status: "expired" };
  const found = await getMeetingWithOwner(meetingId);
  if (!found) return null;
  const res = await admit({ ...found, displayName: req.name, role: "participant", userId: req.userId ?? undefined });
  if (!res.ok) return { status: "error", error: res.error };
  if (res.waiting) return { status: "pending" };
  const { ok: _ok, waiting: _w, ...info } = res;
  return { status: "admitted", info };
}

export async function listPendingRequests(meetingId: string) {
  const rows = await db
    .select({ id: schema.joinRequests.id, name: schema.joinRequests.name, createdAt: schema.joinRequests.createdAt })
    .from(schema.joinRequests)
    .where(and(eq(schema.joinRequests.meetingId, meetingId), eq(schema.joinRequests.status, "pending")));
  return rows.filter((r) => Date.now() - r.createdAt.getTime() <= WAITING_REQUEST_TTL_MS);
}

export async function decideJoinRequest(meetingId: string, requestId: string | "all", approve: boolean) {
  const where =
    requestId === "all"
      ? and(eq(schema.joinRequests.meetingId, meetingId), eq(schema.joinRequests.status, "pending"))
      : and(
          eq(schema.joinRequests.meetingId, meetingId),
          eq(schema.joinRequests.id, requestId),
          eq(schema.joinRequests.status, "pending"),
        );
  const rows = await db
    .update(schema.joinRequests)
    .set({ status: approve ? "approved" : "denied", decidedAt: new Date() })
    .where(where)
    .returning({ id: schema.joinRequests.id });
  return rows.length;
}

/** Closes rooms whose plan time is over. Called periodically from instrumentation.ts */
let lastReap = 0;
/** At most every 20 seconds per server instance */
export async function reapExpiredMeetingsThrottled(): Promise<void> {
  if (Date.now() - lastReap < 20_000) return;
  lastReap = Date.now();
  await reapExpiredMeetings().catch((e) => console.error("reaper failed", e));
  // Serverless hosting has no timers: close meeting notes that went quiet here too
  // (after the response, so joining a meeting never waits for a summary to be written)
  const { finalizeStaleNotes } = await import("@/server/notes");
  const { after } = await import("next/server");
  after(() => finalizeStaleNotes().catch((e) => console.error("notes finalize failed", e)));
}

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
    await deleteBreakoutRooms(m.id).catch(() => {});
    await db.update(schema.meetings).set({ startedAt: null, endsAt: null }).where(eq(schema.meetings.id, m.id));
  }
  return expired.length;
}
