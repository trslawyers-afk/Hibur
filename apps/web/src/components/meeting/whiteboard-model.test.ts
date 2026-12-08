import { describe, expect, it } from "vitest";
import { applySegment, applyUndo, BOARD_COLORS, parseBoard, type Stroke } from "./whiteboard-model";

const c = BOARD_COLORS[0];

describe("whiteboard model", () => {
  it("builds strokes from segments", () => {
    let s: Stroke[] = [];
    s = applySegment(s, "alice", { id: "alice:1", c, w: 3, p: [0.1, 0.2] });
    s = applySegment(s, "alice", { id: "alice:1", c, w: 3, p: [0.3, 0.4, 0.5, 0.6] });
    expect(s).toHaveLength(1);
    expect(s[0].points).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]);
  });

  it("refuses strokes that claim another author, bad colors and bad points", () => {
    const s: Stroke[] = [];
    expect(applySegment(s, "mallory", { id: "alice:1", c, w: 3, p: [0.1, 0.2] })).toBe(s);
    expect(applySegment(s, "alice", { id: "alice:1", c: "url(x)", w: 3, p: [0.1, 0.2] })).toBe(s);
    expect(applySegment(s, "alice", { id: "alice:1", c, w: 3, p: [0.1] })).toBe(s);
    expect(applySegment(s, "alice", { id: "alice:1", c, w: 3, p: [0.1, Number.NaN] })).toBe(s);
  });

  it("clamps coordinates to the board", () => {
    const s = applySegment([], "a", { id: "a:1", c, w: 3, p: [-5, 7] });
    expect(s[0].points).toEqual([0, 1]);
  });

  it("only lets the author undo", () => {
    const s = applySegment([], "alice", { id: "alice:1", c, w: 3, p: [0.1, 0.2] });
    expect(applyUndo(s, "bob", "alice:1")).toHaveLength(1);
    expect(applyUndo(s, "alice", "alice:1")).toHaveLength(0);
  });

  it("validates a received board", () => {
    const s = applySegment([], "alice", { id: "alice:1", c, w: 3, p: [0.1, 0.2] });
    expect(parseBoard(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(parseBoard("nope")).toBeNull();
    expect(parseBoard([{ id: "x" }])).toBeNull();
  });
});
