import { getPlan, type PlanLimits } from "@hibur/config";

export interface JoinDecision {
  allowed: boolean;
  reason?: "meeting_full" | "meeting_time_over";
}

/** Pure decision logic so it can be unit-tested without LiveKit/DB. */
export function decideJoin(opts: {
  limits: PlanLimits;
  currentParticipants: number;
  endsAt: Date | null;
  now?: Date;
}): JoinDecision {
  const now = opts.now ?? new Date();
  if (opts.endsAt && opts.endsAt.getTime() <= now.getTime()) {
    return { allowed: false, reason: "meeting_time_over" };
  }
  if (opts.currentParticipants >= opts.limits.maxParticipants) {
    return { allowed: false, reason: "meeting_full" };
  }
  return { allowed: true };
}

/** When a session starts now, when must it end according to the owner's plan? */
export function computeEndsAt(limits: PlanLimits, startedAt: Date): Date | null {
  if (limits.maxMeetingMinutes == null) return null;
  return new Date(startedAt.getTime() + limits.maxMeetingMinutes * 60_000);
}

export function limitsForPlan(plan: string): PlanLimits {
  return getPlan(plan);
}
