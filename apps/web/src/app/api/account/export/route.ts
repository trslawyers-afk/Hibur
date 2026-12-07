import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/session";
import { rateLimit } from "@/server/rate-limit";
import { exportAccount } from "@/server/account";

export async function GET() {
  if (!(await rateLimit("export", 5))) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const data = await exportAccount(user.id);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
      "content-disposition": `attachment; filename="hibur-my-data-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
}
