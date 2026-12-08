import { and, eq } from "drizzle-orm";
import { TrackSource, TrackType } from "livekit-server-sdk";
import { db, schema } from "@/server/db";
import { audit } from "@/server/audit";
import { makeTimer, type TimerRequest } from "@/lib/timer";
import { after } from "next/server";
import { finalizeNotes, startNotes } from "@/server/notes";
import {
  type AuthedParticipant,
  deleteBreakoutRooms,
  getRoomMeta,
  parseParticipantMeta,
  patchRoomMeta,
  roomService,
} from "@/server/livekit";

export type ModerationAction =
  | { action: "mute"; identity: string }
  | { action: "mute_all" }
  | { action: "remove"; identity: string }
  | { action: "make_cohost"; identity: string }
  | { action: "remove_cohost"; identity: string }
  | { action: "set_waiting_room"; enabled: boolean }
  | { action: "set_locked"; enabled: boolean }
  | { action: "set_captions"; enabled: boolean; save?: boolean }
  | { action: "set_timer"; timer: TimerRequest }
  | { action: "end_meeting" };

export type ModerationError = "forbidden" | "not_found" | "cannot_target_host";

/** Pure permission rules (unit-tested). */
export function canModerate(
  actor: "host" | "cohost" | "participant",
  action: ModerationAction["action"],
  target?: "host" | "cohost" | "participant",
): ModerationError | null {
  if (actor === "participant") return "forbidden";
  const hostOnly = ["make_cohost", "remove_cohost", "end_meeting"];
  if (hostOnly.includes(action) && actor !== "host") return "forbidden";
  if (target === "host" && action !== "mute") return "cannot_target_host";
  // A co-host may mute anyone, but may not remove another co-host
  if (actor === "cohost" && target === "cohost" && action === "remove") return "forbidden";
  return null;
}

async function muteAudio(room: string, identity: string) {
  const p = await roomService().getParticipant(room, identity);
  for (const t of p.tracks) {
    if (t.type === TrackType.AUDIO && t.source === TrackSource.MICROPHONE && !t.muted) {
      await roomService().mutePublishedTrack(room, identity, t.sid, true);
    }
  }
}

export async function moderate(room: string, actor: AuthedParticipant, a: ModerationAction): Promise<ModerationError | null> {
  const rs = roomService();
  let targetRole: "host" | "cohost" | "participant" | undefined;
  let target: Awaited<ReturnType<typeof rs.getParticipant>> | undefined;
  if ("identity" in a) {
    try {
      target = await rs.getParticipant(room, a.identity);
    } catch {
      return "not_found";
    }
    targetRole = parseParticipantMeta(target.metadata).role;
  }
  const denied = canModerate(actor.meta.role, a.action, targetRole);
  if (denied) return denied;

  switch (a.action) {
    case "mute":
      await muteAudio(room, a.identity);
      break;
    case "mute_all": {
      const all = await rs.listParticipants(room);
      await Promise.all(all.filter((p) => p.identity !== actor.identity).map((p) => muteAudio(room, p.identity).catch(() => {})));
      break;
    }
    case "remove":
      await rs.removeParticipant(room, a.identity);
      break;
    case "make_cohost":
    case "remove_cohost": {
      const meta = parseParticipantMeta(target!.metadata);
      const role = a.action === "make_cohost" ? "cohost" : "participant";
      await rs.updateParticipant(room, a.identity, { metadata: JSON.stringify({ ...meta, role }) });
      if (meta.userId) {
        if (role === "cohost")
          await db.insert(schema.meetingCohosts).values({ meetingId: room, userId: meta.userId }).onConflictDoNothing();
        else
          await db
            .delete(schema.meetingCohosts)
            .where(and(eq(schema.meetingCohosts.meetingId, room), eq(schema.meetingCohosts.userId, meta.userId)));
      }
      break;
    }
    case "set_locked":
      await patchRoomMeta(room, { locked: a.enabled });
      break;
    case "set_waiting_room":
      await db.update(schema.meetings).set({ waitingRoom: a.enabled }).where(eq(schema.meetings.id, room));
      await patchRoomMeta(room, { waitingRoom: a.enabled });
      break;
    case "set_captions": {
      // Saving a transcript is only offered in the main room; the notes belong to the meeting's owner
      const current = await getRoomMeta(actor.room);
      const isMain = actor.room === room;
      if (a.enabled) {
        let notesId = current.notesId ?? null;
        if (a.save && isMain && !notesId) notesId = await startNotes(room);
        await patchRoomMeta(actor.room, { captions: true, notesId });
      } else {
        await patchRoomMeta(actor.room, { captions: false, notesId: null });
        const done = current.notesId;
        if (done) after(() => finalizeNotes(done));
      }
      break;
    }
    case "set_timer":
      await patchRoomMeta(actor.room, { timer: makeTimer(a.timer) });
      break;
    case "end_meeting": {
      const notesId = (await getRoomMeta(room).catch(() => ({}) as { notesId?: string | null })).notesId;
      if (notesId) after(() => finalizeNotes(notesId));
      await rs.deleteRoom(room);
      await deleteBreakoutRooms(room).catch(() => {});
      await db.update(schema.meetings).set({ startedAt: null, endsAt: null }).where(eq(schema.meetings.id, room));
      break;
    }
  }
  await audit(`moderation.${a.action}`, {
    meetingId: room,
    details: { actor: actor.identity, target: "identity" in a ? a.identity : undefined },
  });
  return null;
}
