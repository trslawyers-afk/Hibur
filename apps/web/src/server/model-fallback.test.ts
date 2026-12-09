import { describe, expect, it } from "vitest";
import { modelsToTry, withModelFallback } from "./model-fallback";

const GEMINI = "https://generativelanguage.googleapis.com/v1beta";

describe("model fallback", () => {
  it("tries lighter Gemini models only for Gemini", () => {
    expect(modelsToTry(GEMINI, "gemini-x")).toEqual(["gemini-x", "gemini-flash-lite-latest", "gemini-flash-latest"]);
    expect(modelsToTry("http://ollama:11434/v1", "qwen")).toEqual(["qwen"]);
  });

  it("moves on when a model is busy, and stops on a real error", async () => {
    const tried: string[] = [];
    const res = await withModelFallback(GEMINI, "gemini-x", async (m) => {
      tried.push(m);
      return new Response(m === "gemini-flash-latest" ? "ok" : "busy", { status: m === "gemini-flash-latest" ? 200 : 503 });
    }, "stt");
    expect(await res.text()).toBe("ok");
    expect(tried).toHaveLength(3);

    const bad: string[] = [];
    await expect(
      withModelFallback(GEMINI, "gemini-x", async (m) => {
        bad.push(m);
        return new Response("bad key", { status: 403 });
      }, "stt"),
    ).rejects.toThrow(/403 bad key/);
    expect(bad).toEqual(["gemini-x"]);
  });
});
