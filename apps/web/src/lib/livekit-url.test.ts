import { describe, expect, it } from "vitest";
import { resolveLivekitUrl } from "./livekit-url";

describe("resolveLivekitUrl", () => {
  it("keeps the configured address on plain http (local dev)", () => {
    expect(resolveLivekitUrl("ws://localhost:7880", { protocol: "http:", host: "localhost:3000" })).toBe("ws://localhost:7880");
  });
  it("uses the HTTPS gateway when the page is secure and the configured address is not", () => {
    expect(resolveLivekitUrl("ws://localhost:7880", { protocol: "https:", host: "192.168.1.5:8443" })).toBe("wss://192.168.1.5:8443");
  });
  it("keeps an explicit secure address (e.g. a hosted LiveKit)", () => {
    expect(resolveLivekitUrl("wss://rtc.example.com", { protocol: "https:", host: "app.example.com" })).toBe("wss://rtc.example.com");
  });
  it("supports same-origin explicitly", () => {
    expect(resolveLivekitUrl("same-origin", { protocol: "https:", host: "app.example.com" })).toBe("wss://app.example.com");
  });
});
