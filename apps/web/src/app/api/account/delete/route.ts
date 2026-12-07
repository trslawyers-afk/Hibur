import { NextResponse } from "next/server";
import { z } from "zod";
import { security } from "@hibur/config";
import { destroySession, getCurrentUser } from "@/server/session";
import { rateLimit } from "@/server/rate-limit";
import { verifyPassword } from "@/server/password";
import { deleteAccount } from "@/server/account";

const Body = z.object({ password: z.string().min(1).max(200), confirm: z.literal(true) });

/** Permanently deletes the signed-in user's account and data. Requires the current password. */
export async function POST(req: Request) {
  if (!(await rateLimit("account-delete", security.authRequestsPerMinute))) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  if (!(await verifyPassword(user.passwordHash, parsed.data.password))) return NextResponse.json({ error: "wrong_password" }, { status: 403 });
  await deleteAccount(user.id);
  await destroySession();
  return NextResponse.json({ ok: true });
}
