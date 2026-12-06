import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { security } from "@hibur/config";
import { db, schema } from "@/server/db";
import { hashPassword, verifyPassword } from "@/server/password";

let dummyHash: Promise<string> | null = null;
import { createSession } from "@/server/session";
import { rateLimit } from "@/server/rate-limit";

const Body = z.object({ email: z.string().trim().toLowerCase().max(200), password: z.string().max(200) });

export async function POST(req: Request) {
  if (!(await rateLimit("auth", security.authRequestsPerMinute)))
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const user = await db.query.users.findFirst({ where: eq(schema.users.email, parsed.data.email) });
  // Always run a hash verification to keep timing similar whether or not the user exists
  dummyHash ??= hashPassword("dummy-password-for-timing");
  const ok = await verifyPassword(user?.passwordHash ?? (await dummyHash), parsed.data.password);
  if (!user || !ok) return NextResponse.json({ error: "invalid_credentials" }, { status: 401 });
  await createSession(user.id);
  return NextResponse.json({ ok: true });
}
