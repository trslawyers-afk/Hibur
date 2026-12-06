import { AccessToken, RoomServiceClient, type VideoGrant } from "livekit-server-sdk";
import { env } from "@/server/env";

export type Role = "host" | "cohost" | "participant";

export interface ParticipantMeta {
  role: Role;
  /** Set for signed-in users; guests have none */
  userId?: string;
}

let client: RoomServiceClient | null = null;
export function roomService(): RoomServiceClient {
  client ??= new RoomServiceClient(env.LIVEKIT_API_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
  return client;
}

export async function createJoinToken(opts: {
  room: string;
  identity: string;
  name: string;
  meta: ParticipantMeta;
  ttlSeconds?: number;
}): Promise<string> {
  const at = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: opts.identity,
    name: opts.name,
    metadata: JSON.stringify(opts.meta),
    ttl: opts.ttlSeconds ?? 6 * 3600,
  });
  const isHost = opts.meta.role === "host" || opts.meta.role === "cohost";
  const grant: VideoGrant = {
    roomJoin: true,
    room: opts.room,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    // Participants must NOT be able to change their own metadata (it holds their role)
    canUpdateOwnMetadata: false,
    roomAdmin: isHost,
  };
  at.addGrant(grant);
  return at.toJwt();
}
