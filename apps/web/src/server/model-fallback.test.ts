import { describe, expect, it } from "vitest";
import { modelsToTry, withModelFallback } from "./model-fallback";

const GEMINI = "https://generativelanguage.googleapis.com/v1beta";

describe("model fallback", () => {
  it("tries other Gemini models only for Gemini", () => {
    expect(modelsToTry(GEMINI, "gemini-x", "a").slice(0, 3)).toEqual(["gemini-x", "gemini-flash-lite-latest", "gemini-flash-latest"]);
    expect(modelsToTry("http://ollama:11434/v1", "qwen", "a")).toEqual(["qwen"]);
  });

  it("moves on when a model is busy, remembers the one that answered, skips missing ones", async () => {
    const tried: string[] = [];
    const res = await withModelFallback(
      GEMINI,
      "gemini-x",
      async (m) => {
        tried.push(m);
        if (m === "gemini-x") return new Response("gone", { status: 404 });
        return new Response(m === "gemini-flash-latest" ? "ok" : "busy", { status: m === "gemini-flash-latest" ? 200 : 503 });
      },
      "b",
    );
    expect(await res.text()).toBe("ok");
    expect(tried).toEqual(["gemini-x", "gemini-flash-lite-latest", "gemini-flash-latest"]);
    expect(modelsToTry(GEMINI, "gemini-x", "b")[0]).toBe("gemini-flash-latest");
    expect(modelsToTry(GEMINI, "gemini-x", "b")).not.toContain("gemini-x");
  });

  it("stops on a real error and reports every try", async () => {
    const bad: string[] = [];
    await expect(
      withModelFallback(GEMINI, "gemini-y", async (m) => {
        bad.push(m);
        return new Response("bad key", { status: 403 });
      }, "c"),
    ).rejects.toThrow(/gemini-y: 403 bad key/);
    expect(bad).toEqual(["gemini-y"]);
  });
});
