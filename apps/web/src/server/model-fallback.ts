/**
 * Free Gemini models are sometimes busy ("503 overloaded") or limited ("429"). Then the same
 * request is tried again on lighter models, which usually answer, so captions keep coming.
 */
const GEMINI_FALLBACKS = ["gemini-flash-lite-latest", "gemini-flash-latest"];
const RETRY = new Set([404, 408, 429, 500, 502, 503, 504]);

export function modelsToTry(apiUrl: string, model: string): string[] {
  if (!apiUrl.includes("generativelanguage.googleapis.com")) return [model];
  return [model, ...GEMINI_FALLBACKS.filter((m) => m !== model)];
}

/** Calls `attempt` with each model in turn until one answers; throws the last error */
export async function withModelFallback(
  apiUrl: string,
  model: string,
  attempt: (model: string) => Promise<Response>,
  what: string,
): Promise<Response> {
  let last = "";
  for (const m of modelsToTry(apiUrl, model)) {
    let res: Response;
    try {
      res = await attempt(m);
    } catch (e) {
      last = `${m}: ${e instanceof Error ? e.message : String(e)}`;
      continue;
    }
    if (res.ok) return res;
    const detail = (await res.text().catch(() => "")).slice(0, 200).replace(/\s+/g, " ");
    last = `${m}: ${res.status} ${detail}`;
    if (!RETRY.has(res.status)) break;
  }
  throw new Error(`${what} failed (${last})`);
}
