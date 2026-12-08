import { meetingSettings } from "@hibur/config";
import { audit } from "@/server/audit";
import { env } from "@/server/env";
import { sttConfigured } from "@/server/stt";
import { translationConfigured } from "@/server/translate";
import { getMeetingWithOwner, type JoinInfo } from "@/server/meetings";
import { limitsForPlan } from "@/lib/limits";
import {
  type AuthedParticipant,
  createJoinToken,
  getRoomMeta,
  isModerator,
  patchRoomMeta,
  roomService,
} from "@/server/livekit";
import { breakoutRoomName, cleanAssignments, MAX_BREAKOUT_ROOMS, type BreakoutRoomDef } from "@/lib/breakout";

/** Breakout rooms use the main meeting's encryption key */
async function e2eeKeyOf(meetingId: string): Promise<string | null> {
  const found = await getMeetingWithOwner(meetingId);
  return found?.meeting.e2ee ? found.meeting.e2eeKey : null;
}

export type BreakoutError = "forbidden" | "not_active" | "not_assigned" | "ended" | "invalid";

export interface BreakoutJoinInfo extends JoinInfo {
  breakout: { id: string; name: string } | null;
}

function validRooms(rooms: BreakoutRoomDef[]): boolean {
  return (
    rooms.length >= 1 &&
    rooms.length <= MAX_BREAKOUT_ROOMS &&
    new Set(rooms.map((r) => r.id)).size === rooms.length &&
    rooms.every((r) => /^[0-9]{1,2}$/.test(r.id) && r.name.trim().length > 0 && r.name.length <= 40)
  );
}

/** Host / co-host: opens the rooms and tells everyone where to go */
export async function openBreakouts(
  meetingId: string,
  actor: AuthedParticipant,
  rooms: BreakoutRoomDef[],
  assign: Record<string, string>,
): Promise<BreakoutError | null> {
  if (!isModerator(actor)) return "forbidden";
  if (!validRooms(rooms)) return "invalid";
  const found = await getMeetingWithOwner(meetingId);
  if (!found) return "ended";
  const main = await getRoomMeta(meetingId);
  const limits = limitsForPlan(found.owner.plan);
  const rs = roomService();
  const existing = new Set((await rs.listRooms(rooms.map((r) => breakoutRoomName(meetingId, r.id)))).map((r) => r.name));
  for (const r of rooms) {
    const name = breakoutRoomName(meetingId, r.id);
    const metadata = JSON.stringify({
      title: `${r.name} · ${main.title ?? found.meeting.title}`,
      endsAt: main.endsAt ?? null,
      recording: false,
      waitingRoom: false,
      captions: !!main.captions,
      breakoutOf: meetingId,
      breakoutName: r.name,
      closing: false,
    });
    if (existing.has(name)) await rs.updateRoomMetadata(name, metadata);
    else
      await rs.createRoom({
        name,
        maxParticipants: limits.maxParticipants,
        emptyTimeout: meetingSettings.emptyRoomTimeoutSeconds,
        departureTimeout: 20,
        metadata,
      });
  }
  await patchRoomMeta(meetingId, { breakout: { active: true, rooms, assign: cleanAssignments(assign, rooms) } });
  await audit("breakout.open", { meetingId, details: { actor: actor.identity, rooms: rooms.length } });
  return null;
}

/** Host / co-host: moves one person to another room (or back to the main room) while rooms are open */
export async function assignBreakout(
  meetingId: string,
  actor: AuthedParticipant,
  identity: string,
  roomId: string | null,
): Promise<BreakoutError | null> {
  if (!isModerator(actor)) return "forbidden";
  const meta = await getRoomMeta(meetingId);
  const b = meta.breakout;
  if (!b) return "not_active";
  if (roomId !== null && !b.rooms.some((r) => r.id === roomId)) return "invalid";
  const assign = { ...b.assign };
  if (roomId === null) delete assign[identity];
  else assign[identity] = roomId;
  await patchRoomMeta(meetingId, { breakout: { ...b, assign } });
  return null;
}

/** Host / co-host: everyone returns to the main room; the rooms are deleted a little later */
export async function closeBreakouts(meetingId: string, actor: AuthedParticipant): Promise<BreakoutError | null> {
  if (!isModerator(actor)) return "forbidden";
  const meta = await getRoomMeta(meetingId);
  const b = meta.breakout;
  if (!b) return "not_active";
  await patchRoomMeta(meetingId, { breakout: { ...b, active: false } });
  const names = b.rooms.map((r) => breakoutRoomName(meetingId, r.id));
  const live = await roomService().listRooms(names);
  await Promise.all(live.map((r) => patchRoomMeta(r.name, { closing: true }).catch(() => {})));
  await audit("breakout.close", { meetingId, details: { actor: actor.identity } });
  return null;
}

/** Rooms that were closed and are still around (stragglers) are removed */
export async function deleteClosedBreakouts(meetingId: string): Promise<void> {
  const meta = await getRoomMeta(meetingId).catch(() => null);
  if (meta?.breakout?.active) return;
  const rooms = meta?.breakout?.rooms ?? [];
  await Promise.all(rooms.map((r) => roomService().deleteRoom(breakoutRoomName(meetingId, r.id)).catch(() => {})));
}

async function tokenFor(actor: AuthedParticipant, room: string) {
  return createJoinToken({ room, identity: actor.identity, name: actor.name, meta: actor.meta });
}

/** Join my breakout room (a host / co-host may join any room) */
export async function joinBreakout(
  meetingId: string,
  actor: AuthedParticipant,
  roomId: string | null,
): Promise<BreakoutJoinInfo | BreakoutError> {
  const main = await getRoomMeta(meetingId);
  const b = main.breakout;
  if (!b?.active) return "not_active";
  const target = isModerator(actor) && roomId ? roomId : b.assign[actor.identity];
  const def = b.rooms.find((r) => r.id === target);
  if (!def) return "not_assigned";
  const room = breakoutRoomName(meetingId, def.id);
  return {
    token: await tokenFor(actor, room),
    serverUrl: env.NEXT_PUBLIC_LIVEKIT_URL,
    identity: actor.identity,
    role: actor.meta.role,
    endsAt: main.endsAt ?? null,
    title: `${def.name} · ${main.title ?? ""}`,
    recordingAvailable: false,
    serverCaptions: sttConfigured(),
    translation: translationConfigured(),
    e2eeKey: await e2eeKeyOf(meetingId),
    breakout: { id: def.id, name: def.name },
  };
}

/** Back to the main room (from a breakout room, even one that was already deleted) */
export async function returnToMain(meetingId: string, actor: AuthedParticipant): Promise<BreakoutJoinInfo | BreakoutError> {
  const [room] = await roomService().listRooms([meetingId]);
  if (!room) return "ended";
  const main = await getRoomMeta(meetingId);
  return {
    token: await tokenFor(actor, meetingId),
    serverUrl: env.NEXT_PUBLIC_LIVEKIT_URL,
    identity: actor.identity,
    role: actor.meta.role,
    endsAt: main.endsAt ?? null,
    title: main.title ?? "",
    recordingAvailable: env.STORAGE_PROVIDER !== "none",
    serverCaptions: sttConfigured(),
    translation: translationConfigured(),
    e2eeKey: await e2eeKeyOf(meetingId),
    breakout: null,
  };
}
