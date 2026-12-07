/**
 * Which LiveKit address the browser should connect to.
 * - "same-origin" (or empty): the video server is behind the same HTTPS gateway as the app (/rtc).
 * - When the page itself is HTTPS but the configured address is plain ws:// (local dev default),
 *   the browser would block it (mixed content), so use the gateway on the same origin instead.
 */
export function resolveLivekitUrl(configured: string, location: { protocol: string; host: string }): string {
  const sameOrigin = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`;
  if (!configured || configured === "same-origin") return sameOrigin;
  if (location.protocol === "https:" && configured.startsWith("ws://")) return sameOrigin;
  return configured;
}

/** Screen sharing is not available inside mobile browsers / app web views. */
export function canShareScreen(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";
}
