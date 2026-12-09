import { env } from "@/server/env";
import { withModelFallback } from "@/server/model-fallback";
import type { MeetingSummary } from "@/server/db/schema";
import { chunkText, parseSummary, summaryPrompt } from "@/lib/notes";

/** Is a summary model configured? (see SUMMARY_API_URL in .env.example / docs) */
export function summarizerConfigured(): boolean {
  return env.SUMMARY_API_URL !== "" && env.SUMMARY_MODEL !== "";
}

async function chat(system: string, user: string): Promise<string> {
  const base = env.SUMMARY_API_URL.replace(/\/+$/, "");
  const res = await withModelFallback(base, env.SUMMARY_MODEL, (model, signal) => fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(env.SUMMARY_API_KEY ? { authorization: `Bearer ${env.SUMMARY_API_KEY}` } : {}),
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    signal,
  }), "summary API", { timeoutMs: 240_000 });
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("summary API returned no text");
  return content;
}

/** Summarizes caption text. Long meetings are summarized in parts, then the parts are combined. */
export async function summarize(text: string, language: string): Promise<MeetingSummary> {
  const system = summaryPrompt(language);
  const MAX = 40_000;
  if (text.length <= MAX) return parseSummary(await chat(system, text));
  const parts: MeetingSummary[] = [];
  for (const chunk of chunkText(text, MAX)) parts.push(parseSummary(await chat(system, chunk)));
  const combined = parts
    .map((p, i) => `Part ${i + 1}:\n${JSON.stringify(p)}`)
    .join("\n\n");
  return parseSummary(
    await chat(system + "\nYou get summaries of consecutive parts of one meeting; merge them into one summary.", combined),
  );
}

export const summaryModelName = () => env.SUMMARY_MODEL;
