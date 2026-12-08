import { describe, expect, it } from "vitest";
import { endPoll, parsePolls, startPoll, tally, vote } from "./poll-model";

describe("poll model", () => {
  const base = startPoll([], { id: "p1", q: " Lunch? ", o: ["Pizza", " Sushi ", ""] });

  it("creates a clean poll", () => {
    expect(base).toHaveLength(1);
    expect(base[0]).toMatchObject({ question: "Lunch?", options: ["Pizza", "Sushi"], open: true });
    expect(startPoll([], { id: "p2", q: "Only one?", o: ["yes"] })).toHaveLength(0);
  });

  it("counts one vote per person, changeable while open", () => {
    let p = vote(base, "a", "p1", 0);
    p = vote(p, "b", "p1", 1);
    p = vote(p, "a", "p1", 1);
    expect(tally(p[0])).toEqual({ counts: [0, 2], total: 2 });
    p = vote(p, "c", "p1", 5);
    expect(tally(p[0]).total).toBe(2);
    p = endPoll(p, "p1");
    p = vote(p, "d", "p1", 0);
    expect(tally(p[0]).total).toBe(2);
  });

  it("validates polls received from others", () => {
    const p = endPoll(vote(base, "a", "p1", 1), "p1");
    expect(parsePolls(JSON.parse(JSON.stringify(p)))).toEqual(p);
    expect(parsePolls({})).toBeNull();
  });
});
