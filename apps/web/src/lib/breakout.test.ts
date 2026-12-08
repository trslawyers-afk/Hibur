import { describe, expect, it } from "vitest";
import { autoAssign, breakoutRoomName, cleanAssignments, isBreakoutRoomName, mainRoomOf, makeRooms } from "./breakout";

describe("breakout rooms", () => {
  it("names rooms and finds their meeting", () => {
    const n = breakoutRoomName("abcdefghjkmn", "3");
    expect(n).toBe("abcdefghjkmn--b3");
    expect(mainRoomOf(n)).toBe("abcdefghjkmn");
    expect(mainRoomOf("abcdefghjkmn")).toBe("abcdefghjkmn");
    expect(isBreakoutRoomName(n)).toBe(true);
    expect(isBreakoutRoomName("abcdefghjkmn")).toBe(false);
  });

  it("makes 1..20 rooms", () => {
    expect(makeRooms(3, (i) => `Room ${i}`).map((r) => r.name)).toEqual(["Room 1", "Room 2", "Room 3"]);
    expect(makeRooms(0, String)).toHaveLength(1);
    expect(makeRooms(99, String)).toHaveLength(20);
  });

  it("spreads people evenly", () => {
    const rooms = makeRooms(3, String);
    const a = autoAssign(["a", "b", "c", "d", "e", "f", "g"], rooms);
    const sizes = rooms.map((r) => Object.values(a).filter((x) => x === r.id).length).sort();
    expect(sizes).toEqual([2, 2, 3]);
  });

  it("drops assignments to missing rooms", () => {
    expect(cleanAssignments({ a: "1", b: "9" }, makeRooms(2, String))).toEqual({ a: "1" });
  });
});
