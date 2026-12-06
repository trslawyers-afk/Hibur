import { and, eq } from "drizzle-orm";
import type { PlanId } from "@hibur/config";
import { db, schema } from "@/server/db";
import type { User } from "@/server/db/schema";
import { env } from "@/server/env";

/**
 * Payment abstraction. Today only "mock" (test mode, no money moves).
 * To go live, add e.g. a Stripe / Cardcom / PayPlus implementation of this interface
 * and set PAYMENT_PROVIDER in .env. The rest of the app does not change.
 */
export interface PaymentProvider {
  readonly id: string;
  readonly testMode: boolean;
  /** Returns a URL to send the user to for paying */
  createCheckout(user: User, plan: PlanId): Promise<{ url: string }>;
  /** Cancels the user's active subscription with the provider */
  cancel(subscriptionRef: string | null): Promise<void>;
}

class MockPaymentProvider implements PaymentProvider {
  readonly id = "mock";
  readonly testMode = true;
  async createCheckout(user: User, plan: PlanId) {
    const [s] = await db.insert(schema.paymentSessions).values({ userId: user.id, provider: this.id, plan }).returning();
    return { url: `/billing/checkout/${s.id}` };
  }
  async cancel() {
    /* nothing to call */
  }
}

let instance: PaymentProvider | null = null;
export function payments(): PaymentProvider {
  instance ??= env.PAYMENT_PROVIDER === "mock" ? new MockPaymentProvider() : new MockPaymentProvider();
  return instance;
}

/** Provider-independent: called when a payment succeeded (by the mock page today, a webhook later). */
export async function activateSubscription(userId: string, plan: PlanId, provider: string, providerRef: string | null) {
  const periodEnd = new Date();
  periodEnd.setMonth(periodEnd.getMonth() + 1);
  await db.transaction(async (tx) => {
    await tx
      .update(schema.subscriptions)
      .set({ status: "canceled", canceledAt: new Date() })
      .where(and(eq(schema.subscriptions.userId, userId), eq(schema.subscriptions.status, "active")));
    await tx.insert(schema.subscriptions).values({ userId, plan, provider, providerRef, status: "active", currentPeriodEnd: periodEnd });
    await tx.update(schema.users).set({ plan }).where(eq(schema.users.id, userId));
  });
}

export async function cancelSubscription(userId: string) {
  const sub = await db.query.subscriptions.findFirst({
    where: and(eq(schema.subscriptions.userId, userId), eq(schema.subscriptions.status, "active")),
  });
  if (sub) await payments().cancel(sub.providerRef);
  await db.transaction(async (tx) => {
    await tx
      .update(schema.subscriptions)
      .set({ status: "canceled", canceledAt: new Date() })
      .where(and(eq(schema.subscriptions.userId, userId), eq(schema.subscriptions.status, "active")));
    await tx.update(schema.users).set({ plan: "free" }).where(eq(schema.users.id, userId));
  });
}
