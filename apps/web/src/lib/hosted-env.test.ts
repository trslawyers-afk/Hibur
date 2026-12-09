import { describe, expect, it } from "vitest";
import { hostedDefaults } from "./hosted-env";

describe("hostedDefaults", () => {
  it("leaves the Docker setup alone", () => {
    const e = { DATABASE_URL: "postgres://x", AUTH_SECRET: "s".repeat(40) };
    expect(hostedDefaults(e)).toEqual(e);
  });

  it("derives LiveKit API and browser URLs from LIVEKIT_URL", () => {
    const out = hostedDefaults({ LIVEKIT_URL: "wss://demo-abc.livekit.cloud/" });
    expect(out.NEXT_PUBLIC_LIVEKIT_URL).toBe("wss://demo-abc.livekit.cloud");
    expect(out.LIVEKIT_API_URL).toBe("https://demo-abc.livekit.cloud");
  });

  it("builds Gmail SMTP settings from an app password", () => {
    const out = hostedDefaults({ GMAIL_ADDRESS: "me.x@gmail.com", GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop" });
    expect(out.SMTP_URL).toBe("smtps://me.x%40gmail.com:abcdefghijklmnop@smtp.gmail.com:465");
    expect(out.EMAIL_PROVIDER).toBe("smtp");
    expect(out.EMAIL_FROM).toContain("<me.x@gmail.com>");
  });

  it("on Vercel: https app URL, secure cookies, no recording storage, derived session key", () => {
    const out = hostedDefaults({ VERCEL: "1", VERCEL_PROJECT_PRODUCTION_URL: "hibur.vercel.app", DATABASE_URL: "postgres://u:p@h/db" });
    expect(out.APP_URL).toBe("https://hibur.vercel.app");
    expect(out.COOKIE_SECURE).toBe("true");
    expect(out.STORAGE_PROVIDER).toBe("none");
    expect(out.AUTH_SECRET).toMatch(/^[0-9a-f]{64}$/);
    // Stable across cold starts, different per database
    expect(hostedDefaults({ VERCEL: "1", DATABASE_URL: "postgres://u:p@h/db" }).AUTH_SECRET).toBe(out.AUTH_SECRET);
    expect(hostedDefaults({ VERCEL: "1", DATABASE_URL: "postgres://u:q@h/db" }).AUTH_SECRET).not.toBe(out.AUTH_SECRET);
  });

  it("an explicitly set value always wins", () => {
    const out = hostedDefaults({ VERCEL: "1", APP_URL: "https://meet.example.com", AUTH_SECRET: "k".repeat(40), DATABASE_URL: "x" });
    expect(out.APP_URL).toBe("https://meet.example.com");
    expect(out.AUTH_SECRET).toBe("k".repeat(40));
  });
});

describe("hosted summaries", () => {
  it("turns a Gemini key into summary settings", () => {
    const out = hostedDefaults({ GEMINI_API_KEY: " abc " });
    expect(out.SUMMARY_API_URL).toBe("https://generativelanguage.googleapis.com/v1beta/openai");
    expect(out.SUMMARY_API_KEY).toBe("abc");
    expect(out.SUMMARY_MODEL).toBe("gemini-3.8-flash");
    // The same key gives phones their captions
    expect(out.STT_API_KEY).toBe("abc");
    expect(out.STT_MODEL).toBe("gemini-flash-lite-latest");
  });
  it("keeps explicit settings", () => {
    const out = hostedDefaults({ GEMINI_API_KEY: "abc", SUMMARY_API_URL: "http://x/v1" });
    expect(out.SUMMARY_API_URL).toBe("http://x/v1");
  });
});
