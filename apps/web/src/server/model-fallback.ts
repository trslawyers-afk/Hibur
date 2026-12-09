/**
 * Free Gemini models are sometimes busy ("503 overloaded"), limited ("429") or slow. Then the
 * same request is tried on other models. The model that answered last is tried first next time,
 * and a model that does not exist for this key (404) is not tried again.
 */
const GEMINI_FALLBACKS = ["gemini-flash-lite-latest", "gemini-flash-latest", "gemini-2.5-flash-lite", "gemini-2.5-flash"];
const RETRY = new Set([404, 408, 429, 500, 502, 503, 504]);

const lastGood = new Map<string, string>();
const missing = new Set<string>();

export function modelsToTry(apiUrl: string, model: string, what = "", extra: string[] = []): string[] {
  if (!apiUrl.includes("generativelanguage.googleapis.com")) return [model];
  const first = lastGood.get(what);
  const all = [...(first ? [first] : []), model, ...extra, ...GEMINI_FALLBACKS].filter((m) => m && !missing.has(m));
  return [...new Set(all)];
}

/** Calls `attempt` with each model in turn until one answers; throws with what each model said */
export async function withModelFallback(
  apiUrl: string,
  model: string,
  attempt: (model: string, signal: AbortSignal) => Promise<Response>,
  what: string,
  opts: { timeoutMs?: number; extra?: string[]; maxTries?: number } = {},
): Promise<Response> {
  const tries: string[] = [];
  const models = modelsToTry(apiUrl, model, what, opts.extra).slice(0, opts.maxTries ?? 4);
  for (const m of models) {
    const started = Date.now();
    let res: Response;
    try {
      res = await attempt(m, AbortSignal.timeout(opts.timeoutMs ?? 60_000));
    } catch (e) {
      tries.push(`${m}: ${e instanceof Error ? e.message : String(e)} after ${Date.now() - started}ms`);
      continue;
    }
    if (res.ok) {
      lastGood.set(what, m);
      const ms = Date.now() - started;
      if (tries.length || ms > 2_500) console.info(`${what}: ${m} answered in ${ms}ms${tries.length ? ` after ${tries.join("; ")}` : ""}`);
      return res;
    }
    const detail = (await res.text().catch(() => "")).slice(0, 160).replace(/\s+/g, " ");
    tries.push(`${m}: ${res.status} ${detail} after ${Date.now() - started}ms`);
    if (res.status === 404) missing.add(m);
    if (lastGood.get(what) === m) lastGood.delete(what);
    if (!RETRY.has(res.status)) break;
  }
  throw new Error(`${what} failed (${tries.join("; ")})`);
}
