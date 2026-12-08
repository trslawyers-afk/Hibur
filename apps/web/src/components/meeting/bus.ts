"use client";

import { useCallback, useEffect, useRef } from "react";
import { useLocalParticipant, useRoomContext } from "@livekit/components-react";
import { RoomEvent, type Participant, type RemoteParticipant } from "livekit-client";
import { parseMeta } from "./chat";

/** Data-channel topics of the in-meeting features */
export const TOPIC = {
  reaction: "hibur.reaction",
  whiteboard: "hibur.wb",
  whiteboardSync: "hibur.wb.sync",
  poll: "hibur.poll",
  caption: "hibur.caption",
  qa: "hibur.qa",
  qaSync: "hibur.qa.sync",
} as const;
type Topic = (typeof TOPIC)[keyof typeof TOPIC];

/** Small JSON messages; anything bigger goes through a text stream */
const MAX_MESSAGE_BYTES = 14_000;

export const isModParticipant = (p?: Participant | null) => {
  const r = parseMeta(p?.metadata).role;
  return r === "host" || r === "cohost";
};

/** Receives JSON messages on a topic. The sender is the real participant (set by the server, not forgeable). */
export function useBus<T>(topic: Topic, onMessage: (msg: T, from: RemoteParticipant) => void) {
  const room = useRoomContext();
  const handler = useRef(onMessage);
  handler.current = onMessage;
  useEffect(() => {
    const decoder = new TextDecoder();
    const on = (payload: Uint8Array, from?: RemoteParticipant, _kind?: unknown, t?: string) => {
      if (t !== topic || !from || payload.byteLength > MAX_MESSAGE_BYTES) return;
      try {
        handler.current(JSON.parse(decoder.decode(payload)) as T, from);
      } catch {
        /* ignore malformed */
      }
    };
    room.on(RoomEvent.DataReceived, on);
    return () => {
      room.off(RoomEvent.DataReceived, on);
    };
  }, [room, topic]);
}

/** Sends a JSON message on a topic, to everyone or to the given identities */
export function useSend(topic: Topic) {
  const { localParticipant } = useLocalParticipant();
  return useCallback(
    async (msg: unknown, opts: { to?: string[]; lossy?: boolean } = {}) => {
      const data = new TextEncoder().encode(JSON.stringify(msg));
      if (data.byteLength > MAX_MESSAGE_BYTES) return;
      try {
        await localParticipant.publishData(data, {
          topic,
          reliable: !opts.lossy,
          destinationIdentities: opts.to,
        });
      } catch (e) {
        console.warn("send failed", e);
      }
    },
    [localParticipant, topic],
  );
}

/**
 * Who answers a late joiner's "send me the current state" request: the host/co-host with the
 * smallest identity, or if there is none, the participant who joined first. Exactly one answers.
 */
export function isStateKeeper(me: Participant, everyone: Participant[], requester?: string): boolean {
  const all = everyone.filter((p) => p.identity !== requester);
  const mods = all.filter((p) => isModParticipant(p));
  if (mods.length > 0) return [...mods].sort((a, b) => a.identity.localeCompare(b.identity))[0].identity === me.identity;
  const byJoin = [...all].sort((a, b) => (a.joinedAt?.getTime() ?? 0) - (b.joinedAt?.getTime() ?? 0) || a.identity.localeCompare(b.identity));
  return byJoin[0]?.identity === me.identity;
}
