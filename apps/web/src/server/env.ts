import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().default("postgres://hibur:hibur@localhost:5432/hibur"),
  REDIS_URL: z.string().optional(),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  /** URL the server uses to call LiveKit's API (inside Docker: http://livekit:7880) */
  LIVEKIT_API_URL: z.string().default("http://localhost:7880"),
  /** URL the browser uses to connect to LiveKit (ws:// locally, wss:// in production) */
  NEXT_PUBLIC_LIVEKIT_URL: z.string().default("ws://localhost:7880"),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(32),
  /** Set to "true" when served over HTTPS so cookies get the Secure flag */
  COOKIE_SECURE: z.enum(["true", "false"]).default("false"),
});

function load() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    // During `next build` env vars may be missing; fall back to obviously-fake dev values.
    if (process.env.NEXT_PHASE === "phase-production-build") {
      return schema.parse({
        AUTH_SECRET: "build-time-placeholder-build-time-placeholder",
        LIVEKIT_API_KEY: "build",
        LIVEKIT_API_SECRET: "build-time-placeholder-build-time-placeholder",
      });
    }
    throw new Error("Invalid environment: " + parsed.error.message);
  }
  return parsed.data;
}

export const env = load();
