import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/server/session";
import { deleteTranscript, getOwnTranscript } from "@/server/transcripts";
import { toTxt, toVtt } from "@/lib/transcript-format";
import { audit } from "@/server/audit";

/** Download the transcript: ?format=txt | vtt | json. Owner only (404 for everyone else). */
export async function GET(req: Request, ctx: { params: Promise<{ rid: string }> }) {
  const { rid } = await ctx.params;
  const user = await getCurrentUser();
  const own = user ? await getOwnTranscript(rid, user.id) : null;
  if (!user || !own?.transcript) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const tr = own.transcript;
  const format = new URL(req.url).searchParams.get("format") ?? "txt";
  await audit("transcript.download", { userId: user.id, meetingId: tr.meetingId, details: { recordingId: rid, format } });
  const base = { "cache-control": "private, no-store" };
  const name = `transcript-${tr.meetingId}`;
  if (format === "json") {
    return new Response(
      JSON.stringify({ title: own.title, language: tr.language, createdAt: tr.createdAt, summary: tr.summary, segments: tr.segments, text: tr.text }, null, 2),
      { headers: { ...base, "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${name}.json"` } },
    );
  }
  if (format === "vtt") {
    return new Response(toVtt(tr.segments), {
      headers: { ...base, "content-type": "text/vtt; charset=utf-8", "content-disposition": `attachment; filename="${name}.vtt"` },
    });
  }
  const t = await getTranslations({ locale: user.locale === "en" ? "en" : "he", namespace: "transcript" });
  const txt = toTxt(own.title, tr.segments, tr.summary, {
    summary: t("summary"),
    keyPoints: t("keyPoints"),
    decisions: t("decisions"),
    actionItems: t("actionItems"),
    owner: t("owner"),
    due: t("due"),
    transcript: t("transcript"),
  });
  // BOM so Windows Notepad shows Hebrew correctly
  return new Response("﻿" + txt, {
    headers: { ...base, "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="${name}.txt"` },
  });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ rid: string }> }) {
  const { rid } = await ctx.params;
  const user = await getCurrentUser();
  const own = user ? await getOwnTranscript(rid, user.id) : null;
  if (!user || !own) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await deleteTranscript(rid, user.id);
  return NextResponse.json({ ok: true });
}
