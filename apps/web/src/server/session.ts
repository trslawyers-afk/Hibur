import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { security } from "@hibur/config";
import { env } from "@/server/env";
import { isOwnerEmail } from "@/lib/owners";
import { db, schema } from "@/server/db";

const COOKIE = "hibur_session";
const key = () => new TextEncoder().encode(env.AUTH_SECRET);

export async function createSession(userId: string) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${security.sessionDays}d`)
    .sign(key());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: security.sessionDays * 86400,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export async function getSessionUserId(): Promise<string | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

export async function getCurrentUser() {
  const id = await getSessionUserId();
  if (!id) return null;
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, id) });
  if (!user) return null;
  // Owners (OWNER_EMAILS in .env) always have the full plan, free, even after "cancel"
  if (user.plan !== "pro" && isOwnerEmail(user.email, env.OWNER_EMAILS)) {
    await db.update(schema.users).set({ plan: "pro" }).where(eq(schema.users.id, user.id));
    return { ...user, plan: "pro" };
  }
  return user;
}
