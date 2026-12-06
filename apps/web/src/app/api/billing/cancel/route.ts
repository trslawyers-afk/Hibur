import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/session";
import { cancelSubscription } from "@/server/providers/payments";
import { audit } from "@/server/audit";

export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await cancelSubscription(user.id);
  await audit("billing.cancel", { userId: user.id });
  return NextResponse.json({ ok: true });
}
