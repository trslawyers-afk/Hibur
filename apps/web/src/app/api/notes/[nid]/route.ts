import { NextResponse, after } from "next/server";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/server/session";
import { deleteNotes, finalizeNotes, getOwnNotes } from "@/server/notes";
import { summarizerConfigured } from "@/server/summarize";
import { linesToSegments } from "@/lib/notes";
import { toTxt } from "@/lib/transcript-format";
import { audit } from "@/server/audit";

/** Download meeting notes: ?format=txt | json. Owner only (404 for everyone else). */
export async function GET(req: Request, ctx: { params: Promise<{ nid: string }> }) {
  const { nid } = await ctx.params;
  const user = await getCurrentUser();
  const n = user ? await getOwnNotes(nid, user.id) : null;
  if (!user || !n) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const format = new URL(req.url).searchParams.get("format") ?? "txt";
  await audit("notes.download", { userId: user.id, meetingId: n.meetingId, details: { notesId: nid, format } });
  const base = { "cache-control": "private, no-store" };
  const name = `notes-${n.meetingId}`;
  if (format === "json") {
    return new Response(JSON.stringify({ title: n.title, createdAt: n.createdAt, summary: n.summary, lines: n.lines }, null, 2), {
      headers: { ...base, "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${name}.json"` },
    });
  }
  const t = await getTranslations({ locale: user.locale === "en" ? "en" : "he", namespace: "transcript" });
  const txt = toTxt(n.title, linesToSegments(n.lines), n.summary, {
    summary: t("summary"),
    keyPoints: t("keyPoints"),
    decisions: t("decisions"),
    actionItems: t("actionItems"),
    owner: t("owner"),
    due: t("due"),
    transcript: t("transcript"),
  });
  return new Response("﻿" + txt, {
    headers: { ...base, "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="${name}.txt"` },
  });
}

/** Write (or rewrite) the summary now */
export async function POST(_req: Request, ctx: { params: Promise<{ nid: string }> }) {
  const { nid } = await ctx.params;
  const user = await getCurrentUser();
  const n = user ? await getOwnNotes(nid, user.id) : null;
  if (!user || !n) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!summarizerConfigured() && n.status !== "collecting") return NextResponse.json({ error: "no_summarizer" }, { status: 409 });
  after(() => finalizeNotes(nid, { retry: true }));
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ nid: string }> }) {
  const { nid } = await ctx.params;
  const user = await getCurrentUser();
  if (!user || !(await deleteNotes(nid, user.id))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
