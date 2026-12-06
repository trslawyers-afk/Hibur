import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { activateSubscription } from "@/server/providers/payments";
import { audit } from "@/server/audit";
import type { PlanId } from "@hibur/config";

const Body = z.object({ sessionId: z.string().uuid() });

/**
 * MOCK provider only: the fake checkout page calls this to "pay".
 * A real provider would instead call a signed webhook.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const [s] = await db
    .update(schema.paymentSessions)
    .set({ status: "completed" })
    .where(
      and(
        eq(schema.paymentSessions.id, parsed.data.sessionId),
        eq(schema.paymentSessions.userId, user.id),
        eq(schema.paymentSessions.status, "open"),
        eq(schema.paymentSessions.provider, "mock"),
      ),
    )
    .returning();
  if (!s) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await activateSubscription(user.id, s.plan as PlanId, "mock", s.id);
  await audit("billing.subscribe", { userId: user.id, details: { plan: s.plan, provider: "mock", testMode: true } });
  return NextResponse.json({ ok: true });
}
