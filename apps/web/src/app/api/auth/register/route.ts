import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { security } from "@hibur/config";
import { db, schema } from "@/server/db";
import { hashPassword } from "@/server/password";
import { createSession } from "@/server/session";
import { rateLimit } from "@/server/rate-limit";
import { audit } from "@/server/audit";

const Body = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(8).max(200),
  locale: z.string().max(5).optional(),
  acceptPrivacy: z.literal(true),
});

export async function POST(req: Request) {
  if (!(await rateLimit("auth", security.authRequestsPerMinute)))
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const { name, email, password, locale } = parsed.data;

  const existing = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
  if (existing) return NextResponse.json({ error: "email_taken" }, { status: 409 });

  const [user] = await db
    .insert(schema.users)
    .values({ name, email, passwordHash: await hashPassword(password), locale: locale === "en" ? "en" : "he" })
    .returning();
  await audit("user.register", { userId: user.id });
  await audit("consent.privacy_policy", { userId: user.id, details: { accepted: true } });
  await createSession(user.id);
  return NextResponse.json({ ok: true });
}
