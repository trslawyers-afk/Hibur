import { NextResponse } from "next/server";
import { WebhookReceiver } from "livekit-server-sdk";
import { env } from "@/server/env";
import { handleEgressEvent } from "@/server/recordings";
import { livekitConfigured } from "@/server/livekit";

const receiver = new WebhookReceiver(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);

/** LiveKit → us. Signed with our API secret; anything unsigned is rejected. */
export async function POST(req: Request) {
  // Never accept webhooks signed with an empty secret (video server not configured yet)
  if (!livekitConfigured()) return NextResponse.json({ error: "not_configured" }, { status: 401 });
  const body = await req.text();
  try {
    const ev = await receiver.receive(body, req.headers.get("authorization") ?? undefined);
    if (ev.event.startsWith("egress_")) await handleEgressEvent(ev);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.warn("invalid webhook", e);
    return NextResponse.json({ error: "invalid" }, { status: 401 });
  }
}
