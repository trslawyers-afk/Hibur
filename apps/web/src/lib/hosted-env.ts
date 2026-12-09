import { createHash } from "node:crypto";

/**
 * Hosted mode (Vercel + Neon + LiveKit Cloud). Fills in what the Docker setup otherwise provides,
 * so a deploy needs only the LiveKit Cloud details (see docs/vercel.md).
 */
type Env = Record<string, string | undefined>;

export function hostedDefaults(e: Env): Env {
  const out: Env = { ...e };
  // One address from LiveKit Cloud (wss://xxx.livekit.cloud) → API (https) + browser (wss) URLs
  if (e.LIVEKIT_URL) {
    const ws = e.LIVEKIT_URL.trim().replace(/\/+$/, "");
    out.NEXT_PUBLIC_LIVEKIT_URL ??= ws;
    out.LIVEKIT_API_URL ??= ws.replace(/^wss:/, "https:").replace(/^ws:/, "http:");
  }
  // Gmail app password → SMTP (same as deploy/install.sh)
  if (e.GMAIL_ADDRESS && e.GMAIL_APP_PASSWORD && !e.SMTP_URL) {
    const user = encodeURIComponent(e.GMAIL_ADDRESS.trim());
    const pass = encodeURIComponent(e.GMAIL_APP_PASSWORD.replace(/\s+/g, ""));
    out.SMTP_URL = `smtps://${user}:${pass}@smtp.gmail.com:465`;
    out.EMAIL_FROM ??= `חיבור <${e.GMAIL_ADDRESS.trim()}>`;
    out.EMAIL_PROVIDER ??= "smtp";
  }
  // A free Google Gemini key → summaries of meeting notes
  if (e.GEMINI_API_KEY && !e.SUMMARY_API_URL) {
    out.SUMMARY_API_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
    out.SUMMARY_API_KEY = e.GEMINI_API_KEY.trim();
    out.SUMMARY_MODEL ??= "gemini-3.8-flash";
  }
  // The same key turns phone speech into captions
  if (e.GEMINI_API_KEY && !e.STT_API_KEY) {
    out.STT_API_KEY = e.GEMINI_API_KEY.trim();
    // The light model answers fastest, which matters for live captions
    out.STT_MODEL ??= e.STT_MODEL || "gemini-flash-lite-latest";
  }
  if (e.VERCEL) {
    const host = e.VERCEL_PROJECT_PRODUCTION_URL || e.VERCEL_URL;
    if (host) out.APP_URL ??= `https://${host}`;
    out.COOKIE_SECURE ??= "true";
    // No recording storage in the free hosted setup unless S3 settings are given
    out.STORAGE_PROVIDER ??= e.S3_ENDPOINT ? "s3" : "none";
    // Session signing key: if none was set, derive one from the database password, a secret
    // only this deployment (and its own database provider) knows.
    if (!e.AUTH_SECRET && e.DATABASE_URL) {
      out.AUTH_SECRET = createHash("sha256").update("hibur-auth-secret:" + e.DATABASE_URL).digest("hex");
    }
  }
  return out;
}
