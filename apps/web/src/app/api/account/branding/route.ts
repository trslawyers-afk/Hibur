import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getPlan } from "@hibur/config";
import { db, schema } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { audit } from "@/server/audit";
import { checkBrandColor, isValidLogo, MAX_LOGO_CHARS } from "@/lib/branding";

const Body = z.object({
  color: z.string().max(7).nullable(),
  logo: z.string().max(MAX_LOGO_CHARS).nullable(),
});

/** Saves the signed-in user's logo and color (Pro feature) */
export async function PUT(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!getPlan(user.plan).branding) return NextResponse.json({ error: "plan_required" }, { status: 402 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const { color, logo } = parsed.data;
  if (color !== null) {
    const problem = checkBrandColor(color);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  }
  if (logo !== null && !isValidLogo(logo)) return NextResponse.json({ error: "bad_logo" }, { status: 400 });
  await db.update(schema.users).set({ brandColor: color, brandLogo: logo }).where(eq(schema.users.id, user.id));
  await audit("account.branding", { userId: user.id });
  return NextResponse.json({ ok: true });
}
