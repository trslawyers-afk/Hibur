import { describe, expect, it } from "vitest";
import { ask, deleteQuestion, markAnswered, parseQuestions, sortQuestions, voteQuestion } from "./qa-model";

describe("Q&A", () => {
  const base = ask([], "dana", "Dana", { id: "dana:1", x: "  מתי ההפסקה?  ", at: 1 });

  it("adds questions, but only under the sender's own id", () => {
    expect(base).toHaveLength(1);
    expect(base[0].text).toBe("מתי ההפסקה?");
    expect(ask(base, "eve", "Eve", { id: "dana:2", x: "fake", at: 2 })).toHaveLength(1);
    expect(ask(base, "dana", "Dana", { id: "dana:1", x: "dup", at: 2 })).toHaveLength(1);
    expect(ask(base, "dana", "Dana", { id: "dana:3", x: "   ", at: 2 })).toHaveLength(1);
  });

  it("counts one vote per person and lets people take it back", () => {
    let qs = voteQuestion(base, "a", "dana:1", true);
    qs = voteQuestion(qs, "a", "dana:1", true);
    qs = voteQuestion(qs, "b", "dana:1", true);
    expect(qs[0].votes).toEqual(["a", "b"]);
    expect(voteQuestion(qs, "a", "dana:1", false)[0].votes).toEqual(["b"]);
  });

  it("sorts by votes, answered last", () => {
    let qs = ask(base, "b", "B", { id: "b:1", x: "second", at: 2 });
    qs = ask(qs, "c", "C", { id: "c:1", x: "third", at: 3 });
    qs = voteQuestion(qs, "x", "c:1", true);
    qs = markAnswered(qs, "dana:1", true);
    expect(sortQuestions(qs).map((q) => q.id)).toEqual(["c:1", "b:1", "dana:1"]);
  });

  it("only the author or a moderator can delete", () => {
    expect(deleteQuestion(base, "dana:1", "eve", false)).toHaveLength(1);
    expect(deleteQuestion(base, "dana:1", "dana", false)).toHaveLength(0);
    expect(deleteQuestion(base, "dana:1", "host", true)).toHaveLength(0);
  });

  it("validates synced state", () => {
    const synced = parseQuestions(JSON.parse(JSON.stringify(voteQuestion(base, "z", "dana:1", true))));
    expect(synced?.[0].votes).toEqual(["z"]);
    expect(parseQuestions("nope")).toBeNull();
    expect(parseQuestions([{ id: "x:1", author: "y", text: "t" }])).toEqual([]);
  });
});
