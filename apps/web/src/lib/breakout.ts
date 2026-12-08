/** Breakout rooms: shared rules for the server and the browser (no server-only imports here). */

export interface BreakoutRoomDef {
  id: string;
  name: string;
}

export interface BreakoutState {
  active: boolean;
  rooms: BreakoutRoomDef[];
  /** participant identity -> breakout room id */
  assign: Record<string, string>;
}

export const MAX_BREAKOUT_ROOMS = 20;
const SEP = "--b";

/** LiveKit room name of a breakout room, e.g. "abcd...--b2" */
export function breakoutRoomName(meetingId: string, roomId: string): string {
  return `${meetingId}${SEP}${roomId}`;
}

/** The meeting a LiveKit room belongs to (itself for the main room) */
export function mainRoomOf(roomName: string): string {
  const i = roomName.indexOf(SEP);
  return i < 0 ? roomName : roomName.slice(0, i);
}

export function isBreakoutRoomName(roomName: string): boolean {
  return roomName.includes(SEP);
}

/** Rooms "1".."count", named with the given template ("Room {n}") */
export function makeRooms(count: number, nameFor: (n: number) => string): BreakoutRoomDef[] {
  const n = Math.max(1, Math.min(MAX_BREAKOUT_ROOMS, Math.floor(count)));
  return Array.from({ length: n }, (_, i) => ({ id: String(i + 1), name: nameFor(i + 1) }));
}

/** Spreads people evenly over the rooms, in random order */
export function autoAssign(identities: string[], rooms: BreakoutRoomDef[], random = Math.random): Record<string, string> {
  const shuffled = [...identities];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const out: Record<string, string> = {};
  shuffled.forEach((id, i) => {
    out[id] = rooms[i % rooms.length].id;
  });
  return out;
}

/** Drops assignments to rooms that do not exist */
export function cleanAssignments(assign: Record<string, string>, rooms: BreakoutRoomDef[]): Record<string, string> {
  const ids = new Set(rooms.map((r) => r.id));
  return Object.fromEntries(Object.entries(assign).filter(([, r]) => ids.has(r)));
}
