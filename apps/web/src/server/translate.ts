import { env } from "@/server/env";
import { withModelFallback } from "@/server/model-fallback";
import { CAPTION_LANGUAGES } from "@/lib/languages";

/** Translation uses the same chat model as summaries (a free Gemini key, or the local Ollama) */
export function translationConfigured(): boolean {
  return env.SUMMARY_API_URL !== "" && env.SUMMARY_MODEL !== "";
}

const cache = new Map<string, string>();
const MAX_CACHE = 2000;

/** Translates one caption line. Many viewers ask for the same line, so answers are kept a while. */
export async function translateLine(text: string, to: string): Promise<string> {
  const lang = CAPTION_LANGUAGES[to];
  if (!lang) throw new Error("unknown language");
  const key = `${to}|${text}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const base = env.SUMMARY_API_URL.replace(/\/+$/, "");
  const res = await withModelFallback(base, env.SUMMARY_MODEL, (model, signal) => fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(env.SUMMARY_API_KEY ? { authorization: `Bearer ${env.SUMMARY_API_KEY}` } : {}),
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 400,
      messages: [
        {
          role: "system",
          content: `You translate live meeting captions into ${lang} (${to}). Reply with the translation only: no quotes, notes or explanations. If the text is already in ${lang}, return it unchanged. Keep names as they are.`,
        },
        { role: "user", content: text },
      ],
    }),
    signal,
  }), "translate", { timeoutMs: 6_000, maxTries: 3 });
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const out = (data.choices?.[0]?.message?.content ?? "").trim().slice(0, 800);
  if (!out) throw new Error("empty translation");
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
  cache.set(key, out);
  return out;
}
