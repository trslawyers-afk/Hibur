import Redis from "ioredis";
import { headers } from "next/headers";
import { env } from "@/server/env";

const g = globalThis as unknown as { redis?: Redis | null; memBuckets?: Map<string, { n: number; reset: number }> };

function redis(): Redis | null {
  if (g.redis !== undefined) return g.redis;
  g.redis = env.REDIS_URL ? new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1, lazyConnect: false }) : null;
  g.redis?.on("error", () => {});
  return g.redis;
}

/** Fixed-window limiter. Uses Redis when available, in-memory otherwise (single instance dev). */
export async function rateLimit(bucket: string, limitPerMinute: number): Promise<boolean> {
  const ip = await clientIp();
  const window = Math.floor(Date.now() / 60_000);
  const key = `rl:${bucket}:${ip}:${window}`;
  const r = redis();
  if (r) {
    try {
      const n = await r.incr(key);
      if (n === 1) await r.expire(key, 61);
      return n <= limitPerMinute;
    } catch {
      /* fall through to memory */
    }
  }
  g.memBuckets ??= new Map();
  const now = Date.now();
  const b = g.memBuckets.get(key);
  if (!b || b.reset < now) {
    g.memBuckets.set(key, { n: 1, reset: now + 60_000 });
    return true;
  }
  b.n++;
  return b.n <= limitPerMinute;
}

async function clientIp(): Promise<string> {
  const h = await headers();
  // Use the LAST hop: it is the one added by our own reverse proxy / Next server,
  // so a client cannot spoof it by sending its own X-Forwarded-For header.
  const xff = h.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean);
  return xff?.at(-1) || h.get("x-real-ip") || "local";
}
