"use client";

import { useCallback } from "react";
import { useLocalParticipant, useParticipantInfo, useRoomInfo } from "@livekit/components-react";
import { parseMeta } from "./chat";
import type { BreakoutState } from "@/lib/breakout";

export interface RoomMetaClient {
  title?: string;
  endsAt?: string | null;
  recording?: boolean;
  recordingId?: string | null;
  /** The host records on their own computer (no cloud storage) */
  recordingLocal?: boolean;
  waitingRoom?: boolean;
  /** Locked by a host: nobody new can join (hosts still can) */
  locked?: boolean;
  captions?: boolean;
  /** Captions are being saved as meeting notes */
  notesId?: string | null;
  /** Raw timer from the server; read it with parseTimer */
  timer?: unknown;
  breakout?: BreakoutState;
  /** Set when this is a breakout room */
  breakoutOf?: string;
  breakoutName?: string;
  closing?: boolean;
}

export function useRoomMeta(): RoomMetaClient {
  const { metadata } = useRoomInfo();
  try {
    return metadata ? JSON.parse(metadata) : {};
  } catch {
    return {};
  }
}

/** My current role (updates live when a host promotes/demotes me) */
export function useMyRole() {
  const { localParticipant } = useLocalParticipant();
  const { metadata } = useParticipantInfo({ participant: localParticipant });
  return parseMeta(metadata).role;
}

/** Calls in-meeting APIs authenticated with my LiveKit token */
export function useMeetingApi(meetingId: string, token: string) {
  return useCallback(
    async (path: string, body?: unknown, method = "POST") => {
      const res = await fetch(`/api/meetings/${meetingId}/${path}`, {
        method,
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    },
    [meetingId, token],
  );
}
