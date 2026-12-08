import { AccessToken, EgressClient, RoomServiceClient, TokenVerifier, type VideoGrant } from "livekit-server-sdk";
import { env } from "@/server/env";

export type Role = "host" | "cohost" | "participant";

export interface ParticipantMeta {
  role: Role;
  /** Set for signed-in users; guests have none */
  userId?: string;
}

/** False until the video server's key and secret are set (hosted setup in progress) */
export function livekitConfigured(): boolean {
  return env.LIVEKIT_API_KEY !== "" && env.LIVEKIT_API_SECRET.length >= 32;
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


let egressClient: EgressClient | null = null;
export function egress(): EgressClient {
  egressClient ??= new EgressClient(env.LIVEKIT_API_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
  return egressClient;
}

/** Room metadata that every client reads (title, time limit, recording state, waiting room) */
export interface RoomMeta {
  title?: string;
  endsAt?: string | null;
  recording?: boolean;
  recordingId?: string | null;
  waitingRoom?: boolean;
}

export async function getRoomMeta(room: string): Promise<RoomMeta> {
  const [r] = await roomService().listRooms([room]);
  try {
    return r?.metadata ? (JSON.parse(r.metadata) as RoomMeta) : {};
  } catch {
    return {};
  }
}

export async function patchRoomMeta(room: string, patch: Partial<RoomMeta>) {
  const current = await getRoomMeta(room);
  await roomService().updateRoomMetadata(room, JSON.stringify({ ...current, ...patch }));
}

export function parseParticipantMeta(metadata: string | undefined): ParticipantMeta {
  try {
    const m = JSON.parse(metadata ?? "");
    if (m && ["host", "cohost", "participant"].includes(m.role)) return m as ParticipantMeta;
  } catch {
    /* ignore */
  }
  return { role: "participant" };
}

export interface AuthedParticipant {
  identity: string;
  name: string;
  meta: ParticipantMeta;
}

/**
 * In-meeting API calls authenticate with the participant's own LiveKit token
 * (Authorization: Bearer <token>). We verify the signature, check it is for this
 * room, and read the participant's CURRENT role from LiveKit (so promotions/demotions
 * take effect immediately and cannot be faked by the client).
 */
export async function authParticipant(req: Request, room: string): Promise<AuthedParticipant | null> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  // Never verify against an empty secret (video server not configured yet)
  if (!token || !livekitConfigured()) return null;
  try {
    const claims = await new TokenVerifier(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET).verify(token);
    if (claims.video?.room !== room || !claims.sub) return null;
    const p = await roomService().getParticipant(room, claims.sub);
    return { identity: p.identity, name: p.name, meta: parseParticipantMeta(p.metadata) };
  } catch {
    return null;
  }
}

export function isModerator(p: AuthedParticipant | null): p is AuthedParticipant {
  return !!p && (p.meta.role === "host" || p.meta.role === "cohost");
}
