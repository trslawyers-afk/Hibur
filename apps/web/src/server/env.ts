import { z } from "zod";
import { hostedDefaults } from "@/lib/hosted-env";


const schema = z.object({
  DATABASE_URL: z.string().default("postgres://hibur:hibur@localhost:5432/hibur"),
  REDIS_URL: z.string().optional(),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  /** URL the server uses to call LiveKit's API (inside Docker: http://livekit:7880) */
  LIVEKIT_API_URL: z.string().default("http://localhost:7880"),
  /** URL the browser uses to connect to LiveKit (ws:// locally, wss:// in production) */
  NEXT_PUBLIC_LIVEKIT_URL: z.string().default("ws://localhost:7880"),
  // Empty = video server not configured yet: the site works, joining a meeting says so
  LIVEKIT_API_KEY: z.string().default(""),
  LIVEKIT_API_SECRET: z
    .string()
    .default("")
    .refine((s) => s === "" || s.length >= 32, "LIVEKIT_API_SECRET must be at least 32 characters"),
  /** Set to "true" when served over HTTPS so cookies get the Secure flag */
  COOKIE_SECURE: z.enum(["true", "false"]).default("false"),
  /** Public base URL of the app (used in emails and calendar invites) */
  APP_URL: z.string().default("http://localhost:3000"),
  /** Comma-separated emails that always get the full (pro) plan for free — e.g. the site owner */
  OWNER_EMAILS: z.string().default(""),

  // ---- Storage (recordings). Default: MinIO in Docker. Works with AWS S3 / Cloudflare R2 too.
  /** "none" turns recording off (hosted setup without storage) */
  STORAGE_PROVIDER: z.enum(["s3", "none"]).default("s3"),
  S3_ENDPOINT: z.string().default("http://localhost:9000"),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().default("hibur-recordings"),
  S3_ACCESS_KEY: z.string().default("hibur"),
  S3_SECRET_KEY: z.string().default("hibur-minio-secret"),
  S3_FORCE_PATH_STYLE: z.enum(["true", "false"]).default("true"),

  // ---- Email. Default: Mailpit in Docker (catches all mail, view at http://localhost:8025)
  EMAIL_PROVIDER: z.enum(["smtp", "console"]).default("console"),
  SMTP_URL: z.string().default("smtp://localhost:1025"),
  EMAIL_FROM: z.string().default("Hibur <no-reply@hibur.local>"),

  // ---- Summaries of meeting notes (from live captions). Any OpenAI-compatible chat API:
  // Docker: the local Ollama (free). Hosted: e.g. a free Google Gemini key. Unset = notes without a summary.
  SUMMARY_API_URL: z.string().default(""),
  SUMMARY_API_KEY: z.string().default(""),
  SUMMARY_MODEL: z.string().default(""),
  // ---- Captions for phones: their browsers cannot turn speech into text during a call, so short
  // pieces of their speech are sent to a speech-to-text model (a free Google Gemini key). Unset = off.
  STT_API_URL: z.string().default("https://generativelanguage.googleapis.com/v1beta"),
  STT_API_KEY: z.string().default(""),
  STT_MODEL: z.string().default(""),

  // ---- Payments. Default: mock (test mode only, no real money)
  PAYMENT_PROVIDER: z.enum(["mock"]).default("mock"),
});

function load() {
  const parsed = schema.safeParse(hostedDefaults(process.env as Record<string, string | undefined>));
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
