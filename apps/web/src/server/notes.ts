import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { privacy } from "@hibur/config";
import { db, schema } from "@/server/db";
import { audit } from "@/server/audit";
import { email } from "@/server/providers/email";
import { env } from "@/server/env";
import { summarize, summarizerConfigured, summaryModelName } from "@/server/summarize";
import { cleanNoteText, formatForSummary, hasMeaningfulContent, MAX_NOTE_LINES } from "@/lib/notes";

/** Starts saving the captions of a meeting into new notes for the meeting's owner */
export async function startNotes(meetingId: string): Promise<string | null> {
  const m = await db.query.meetings.findFirst({ where: eq(schema.meetings.id, meetingId) });
  if (!m) return null;
  const owner = await db.query.users.findFirst({ where: eq(schema.users.id, m.ownerId) });
  if (!owner) return null;
  const [row] = await db
    .insert(schema.meetingNotes)
    .values({ meetingId, ownerId: owner.id, title: m.title, language: owner.locale === "en" ? "en" : "he" })
    .returning({ id: schema.meetingNotes.id });
  await audit("notes.start", { userId: owner.id, meetingId, details: { notesId: row.id } });
  return row.id;
}

/** Adds one spoken line. Appended in SQL so lines from many speakers never overwrite each other. */
export async function appendNoteLine(notesId: string, meetingId: string, name: string, text: unknown): Promise<boolean> {
  const x = cleanNoteText(text);
  if (!x) return false;
  const line = { t: Date.now(), n: name.slice(0, 60) || "?", x };
  const updated = await db
    .update(schema.meetingNotes)
    .set({
      lines: sql`${schema.meetingNotes.lines} || ${JSON.stringify([line])}::jsonb`,
      lastLineAt: new Date(),
    })
    .where(
      and(
        eq(schema.meetingNotes.id, notesId),
        eq(schema.meetingNotes.meetingId, meetingId),
        eq(schema.meetingNotes.status, "collecting"),
        sql`jsonb_array_length(${schema.meetingNotes.lines}) < ${MAX_NOTE_LINES}`,
      ),
    )
    .returning({ id: schema.meetingNotes.id });
  return updated.length > 0;
}

/**
 * Ends the notes: writes the summary (if a summary model is configured and there was enough speech)
 * and emails it to the owner. Safe to call more than once.
 */
export async function finalizeNotes(notesId: string, opts: { retry?: boolean } = {}): Promise<void> {
  const from = opts.retry ? ["collecting", "failed", "ready"] : ["collecting"];
  const [n] = await db
    .update(schema.meetingNotes)
    .set({ status: "summarizing", error: null })
    .where(and(eq(schema.meetingNotes.id, notesId), inArray(schema.meetingNotes.status, from)))
    .returning();
  if (!n) return;
  let summary = n.summary;
  let error: string | null = null;
  if (summarizerConfigured() && hasMeaningfulContent(n.lines)) {
    try {
      summary = await summarize(formatForSummary(n.lines), n.language);
    } catch (e) {
      error = String(e).slice(0, 1000);
      console.warn("notes summary failed", e);
    }
  }
  await db
    .update(schema.meetingNotes)
    .set({ status: error ? "failed" : "ready", summary, error, summaryModel: summary ? summaryModelName() : null })
    .where(eq(schema.meetingNotes.id, notesId));
  if (!n.emailedAt && n.lines.length > 0) await emailNotes(notesId).catch((e) => console.warn("notes email failed", e));
}

async function emailNotes(notesId: string) {
  const n = await db.query.meetingNotes.findFirst({ where: eq(schema.meetingNotes.id, notesId) });
  if (!n) return;
  const owner = await db.query.users.findFirst({ where: eq(schema.users.id, n.ownerId) });
  if (!owner) return;
  const he = n.language !== "en";
  const link = `${env.APP_URL}${he ? "" : "/en"}/dashboard/notes/${n.id}`;
  const s = n.summary;
  const parts: string[] = [];
  if (s?.summary) parts.push(s.summary, "");
  const list = (title: string, items: string[]) => items.length && parts.push(`${title}:`, ...items.map((x) => `- ${x}`), "");
  if (s) {
    list(he ? "עיקרי הדברים" : "Key points", s.key_points);
    list(he ? "החלטות" : "Decisions", s.decisions);
    list(
      he ? "משימות" : "Action items",
      s.action_items.map((a) => [a.task, a.owner, a.due].filter(Boolean).join(" · ")),
    );
  } else {
    parts.push(he ? "התמלול נשמר (בלי סיכום אוטומטי)." : "The transcript was saved (no automatic summary).", "");
  }
  parts.push(he ? `התמלול המלא: ${link}` : `Full transcript: ${link}`);
  await email().send({
    to: owner.email,
    subject: he ? `סיכום הפגישה: ${n.title}` : `Meeting summary: ${n.title}`,
    text: parts.join("\n"),
  });
  await db.update(schema.meetingNotes).set({ emailedAt: new Date() }).where(eq(schema.meetingNotes.id, notesId));
}

/** Notes nobody added to for a while (the meeting ended without the host turning captions off) */
export async function finalizeStaleNotes(idleMinutes = 15): Promise<number> {
  const stale = await db
    .select({ id: schema.meetingNotes.id })
    .from(schema.meetingNotes)
    .where(
      and(
        eq(schema.meetingNotes.status, "collecting"),
        sql`coalesce(${schema.meetingNotes.lastLineAt}, ${schema.meetingNotes.createdAt}) < ${new Date(Date.now() - idleMinutes * 60_000).toISOString()}::timestamptz`,
      ),
    )
    .limit(20);
  for (const s of stale) await finalizeNotes(s.id);
  return stale.length;
}

export async function listNotes(ownerId: string) {
  return db
    .select({
      id: schema.meetingNotes.id,
      title: schema.meetingNotes.title,
      status: schema.meetingNotes.status,
      createdAt: schema.meetingNotes.createdAt,
      lineCount: sql<number>`jsonb_array_length(${schema.meetingNotes.lines})`,
      hasSummary: sql<boolean>`${schema.meetingNotes.summary} IS NOT NULL`,
    })
    .from(schema.meetingNotes)
    .where(eq(schema.meetingNotes.ownerId, ownerId))
    .orderBy(desc(schema.meetingNotes.createdAt))
    .limit(200);
}

/** Owner-only access */
export async function getOwnNotes(id: string, ownerId: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return (
    (await db.query.meetingNotes.findFirst({
      where: and(eq(schema.meetingNotes.id, id), eq(schema.meetingNotes.ownerId, ownerId)),
    })) ?? null
  );
}

export async function deleteNotes(id: string, ownerId: string) {
  const gone = await db
    .delete(schema.meetingNotes)
    .where(and(eq(schema.meetingNotes.id, id), eq(schema.meetingNotes.ownerId, ownerId)))
    .returning({ id: schema.meetingNotes.id });
  if (gone.length) await audit("notes.delete", { userId: ownerId, details: { notesId: id } });
  return gone.length > 0;
}

/** Same retention as recording transcripts (config/product.config.ts → privacy.transcriptRetentionDays) */
export async function applyNotesRetention() {
  if (privacy.transcriptRetentionDays == null) return 0;
  const cutoff = new Date(Date.now() - privacy.transcriptRetentionDays * 86400_000);
  const gone = await db.delete(schema.meetingNotes).where(lt(schema.meetingNotes.createdAt, cutoff)).returning({ id: schema.meetingNotes.id });
  return gone.length;
}
