import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/db", () => ({ db: {}, schema: {} }));
vi.mock("@/server/livekit", () => ({}));
vi.mock("@/server/audit", () => ({ audit: async () => {} }));
vi.mock("@/server/notes", () => ({}));

const { canModerate } = await import("./moderation");

describe("moderation permissions", () => {
  it("participants cannot moderate anything", () => {
    expect(canModerate("participant", "mute_all")).toBe("forbidden");
    expect(canModerate("participant", "remove", "participant")).toBe("forbidden");
  });

  it("host can do everything to non-hosts", () => {
    for (const a of ["mute", "remove", "make_cohost", "remove_cohost"] as const) {
      expect(canModerate("host", a, "participant")).toBeNull();
    }
    expect(canModerate("host", "end_meeting")).toBeNull();
  });

  it("co-host can mute/remove participants and mute all, but not promote or end", () => {
    expect(canModerate("cohost", "mute_all")).toBeNull();
    expect(canModerate("cohost", "remove", "participant")).toBeNull();
    expect(canModerate("cohost", "make_cohost", "participant")).toBe("forbidden");
    expect(canModerate("cohost", "end_meeting")).toBe("forbidden");
    expect(canModerate("cohost", "remove", "cohost")).toBe("forbidden");
  });

  it("nobody can remove or demote the host", () => {
    expect(canModerate("cohost", "remove", "host")).toBe("cannot_target_host");
    expect(canModerate("host", "remove_cohost", "host")).toBe("cannot_target_host");
  });
});
