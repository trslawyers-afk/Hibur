import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/session";
import { payments } from "@/server/providers/payments";

export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (user.plan === "pro") return NextResponse.json({ error: "already_pro" }, { status: 409 });
  return NextResponse.json(await payments().createCheckout(user, "pro"));
}
