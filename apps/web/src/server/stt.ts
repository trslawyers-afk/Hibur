import { env } from "@/server/env";
import { withModelFallback } from "@/server/model-fallback";

/** Is a speech-to-text model configured? (STT_API_KEY, filled from GEMINI_API_KEY when hosted) */
export function sttConfigured(): boolean {
  return env.STT_API_KEY !== "" && env.STT_MODEL !== "";
}

const PROMPT: Record<string, string> = {
  he: "תמלל/י מילה במילה את הדיבור בקטע השמע הזה, בעברית (או בשפה שבה מדברים). החזר/י רק את הטקסט, בלי הסברים ובלי סימנים. אם אין דיבור ברור, החזר/י מחרוזת ריקה.",
  en: "Transcribe the speech in this audio clip word for word, in the language spoken. Return only the text, with no explanations or labels. If there is no clear speech, return an empty string.",
};

/** What the model says when there is nothing to transcribe */
const NOTHING = /^[\s"'.\-–—…]*(\[?(no speech|silence|inaudible|empty|אין דיבור|שקט)\]?)?[\s"'.\-–—…]*$/i;

/** Turns a short WAV clip of one participant's speech into text (Gemini generateContent) */
export async function transcribeClip(wav: Buffer, locale: string): Promise<string> {
  const base = env.STT_API_URL.replace(/\/+$/, "");
  const res = await withModelFallback(base, env.STT_MODEL, (model, signal) => fetch(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": env.STT_API_KEY },
    body: JSON.stringify({
      contents: [
        {
          parts: [{ text: PROMPT[locale] ?? PROMPT.he }, { inline_data: { mime_type: "audio/wav", data: wav.toString("base64") } }],
        },
      ],
      generationConfig: { temperature: 0, maxOutputTokens: 400 },
    }),
    signal,
  }), "speech-to-text", { timeoutMs: 5_000, extra: [env.SUMMARY_MODEL], maxTries: 3 });
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return NOTHING.test(text) ? "" : text.slice(0, 600);
}
