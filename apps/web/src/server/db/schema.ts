import { bigint, boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  /** "free" | "pro" — see config/product.config.ts */
  plan: text("plan").notNull().default("free"),
  locale: text("locale").notNull().default("he"),
  /** Personal branding shown on this user's meetings (Pro): "#rrggbb" */
  brandColor: text("brand_color"),
  /** Small logo as a data: URL (PNG/JPEG/WebP, max ~200KB) */
  brandLogo: text("brand_logo"),
  /** Public booking page address: /book/<slug> (null = no booking page) */
  bookingSlug: text("booking_slug").unique(),
  /** When clients may book (see BookingSettings in src/lib/booking.ts) */
  bookingSettings: jsonb("booking_settings").$type<Record<string, unknown>>(),
  /** The secret iCal address of the user's own calendar (Google / Outlook): its busy times are not offered */
  calendarIcsUrl: text("calendar_ics_url"),
  /** Secret token of this user's meetings feed (/api/calendar/<token>.ics) */
  calendarFeedToken: text("calendar_feed_token").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const meetings = pgTable(
  "meetings",
  {
    /** Random, unguessable id that is also the public link and the LiveKit room name */
    id: text("id").primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** argon2 hash; null = no password */
    passwordHash: text("password_hash"),
    waitingRoom: boolean("waiting_room").notNull().default(false),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    /** Planned duration in minutes (for calendar invites) */
    durationMinutes: integer("duration_minutes").notNull().default(60),
    /** "none" | "daily" | "weekly" | "monthly" */
    recurrence: text("recurrence").notNull().default("none"),
    /** Number of occurrences for recurring meetings */
    recurrenceCount: integer("recurrence_count"),
    /** IANA time zone the meeting was scheduled in, e.g. Asia/Jerusalem */
    timezone: text("timezone").notNull().default("Asia/Jerusalem"),
    /** Set when the first participant joins a session of this meeting */
    startedAt: timestamp("started_at", { withTimezone: true }),
    /** Hard end of the current session (plan duration limit); null = unlimited */
    endsAt: timestamp("ends_at", { withTimezone: true }),
    /** Emails (lower case) of signed-in users who become co-hosts as soon as they join */
    cohostEmails: jsonb("cohost_emails").$type<string[]>().notNull().default([]),
    /** End-to-end encryption: video and sound are encrypted with this meeting's key */
    e2ee: boolean("e2ee").notNull().default(false),
    /** Random key (base64url), handed only to admitted participants */
    e2eeKey: text("e2ee_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("meetings_owner_idx").on(t.ownerId), index("meetings_ends_at_idx").on(t.endsAt)],
);

/** Privacy / compliance trail (Amendment 13 + GDPR): who did what and when. */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id"),
    action: text("action").notNull(),
    meetingId: text("meeting_id"),
    details: jsonb("details"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_user_idx").on(t.userId)],
);

/** Signed-in users promoted to co-host keep that role when they rejoin */
export const meetingCohosts = pgTable(
  "meeting_cohosts",
  {
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.meetingId, t.userId] })],
);

/** Waiting room: a guest asks to enter, a host/co-host approves or denies */
export const joinRequests = pgTable(
  "join_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    userId: uuid("user_id"),
    /** sha256 of the secret only the requesting browser knows */
    secretHash: text("secret_hash").notNull(),
    /** pending | approved | denied | admitted */
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [index("join_requests_meeting_idx").on(t.meetingId, t.status)],
);

export const recordings = pgTable(
  "recordings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    egressId: text("egress_id").notNull(),
    /** recording | processing | ready | failed */
    status: text("status").notNull().default("recording"),
    storageKey: text("storage_key").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    durationSeconds: integer("duration_seconds"),
    startedBy: text("started_by"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("recordings_egress_idx").on(t.egressId), index("recordings_owner_idx").on(t.ownerId)],
);

/** Consent records (Privacy Protection Amendment 13 / GDPR art. 7: be able to prove consent) */
export const consents = pgTable(
  "consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** e.g. "recording" */
    type: text("type").notNull(),
    granted: boolean("granted").notNull(),
    meetingId: text("meeting_id"),
    recordingId: uuid("recording_id"),
    userId: uuid("user_id"),
    participantIdentity: text("participant_identity"),
    participantName: text("participant_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("consents_meeting_idx").on(t.meetingId)],
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** payment provider id, e.g. "mock", "stripe" */
    provider: text("provider").notNull(),
    providerRef: text("provider_ref"),
    plan: text("plan").notNull(),
    /** active | canceled */
    status: text("status").notNull(),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
  },
  (t) => [index("subscriptions_user_idx").on(t.userId)],
);

/** Checkout sessions created by a payment provider (the mock provider uses this table directly) */
export const paymentSessions = pgTable("payment_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  plan: text("plan").notNull(),
  /** open | completed | expired */
  status: text("status").notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Background AI jobs, processed by services/ai-worker (Python).
 * The table is the queue: the worker claims rows with FOR UPDATE SKIP LOCKED.
 */
export const aiJobs = pgTable(
  "ai_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** "transcribe" (transcription + summary) */
    type: text("type").notNull(),
    recordingId: uuid("recording_id")
      .notNull()
      .references(() => recordings.id, { onDelete: "cascade" }),
    /** Spoken language hint: "he" | "en" | "auto" */
    language: text("language").notNull().default("he"),
    /** queued | running | done | failed */
    status: text("status").notNull().default("queued"),
    /** Human-readable step for the UI: downloading | transcribing | summarizing */
    stage: text("stage"),
    /** 0–100 */
    progress: integer("progress").notNull().default(0),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("ai_jobs_status_idx").on(t.status, t.createdAt), index("ai_jobs_recording_idx").on(t.recordingId)],
);

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export interface MeetingSummary {
  summary: string;
  key_points: string[];
  decisions: string[];
  action_items: { task: string; owner: string | null; due: string | null }[];
}

export const transcripts = pgTable(
  "transcripts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recordingId: uuid("recording_id")
      .notNull()
      .references(() => recordings.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    meetingId: text("meeting_id").notNull(),
    language: text("language"),
    text: text("text").notNull(),
    segments: jsonb("segments").$type<TranscriptSegment[]>().notNull(),
    summary: jsonb("summary").$type<MeetingSummary | null>(),
    transcriptionModel: text("transcription_model"),
    summaryModel: text("summary_model"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("transcripts_recording_idx").on(t.recordingId), index("transcripts_owner_idx").on(t.ownerId)],
);

/** One spoken line from live captions: time (ms since epoch), speaker name, text */
export interface NoteLine {
  t: number;
  n: string;
  x: string;
}

/**
 * Meeting notes made from live captions (no recording needed): the host turns on
 * "save transcript", every participant's browser sends its own final caption lines,
 * and at the end a summary is written and sent to the meeting owner.
 */
export const meetingNotes = pgTable(
  "meeting_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    language: text("language").notNull().default("he"),
    lines: jsonb("lines").$type<NoteLine[]>().notNull().default([]),
    /** collecting | summarizing | ready | failed */
    status: text("status").notNull().default("collecting"),
    summary: jsonb("summary").$type<MeetingSummary | null>(),
    summaryModel: text("summary_model"),
    error: text("error"),
    lastLineAt: timestamp("last_line_at", { withTimezone: true }),
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("meeting_notes_owner_idx").on(t.ownerId, t.createdAt), index("meeting_notes_status_idx").on(t.status)],
);

export type User = typeof users.$inferSelect;
export type Recording = typeof recordings.$inferSelect;
export type Meeting = typeof meetings.$inferSelect;

/** Meetings that clients booked on the owner's booking page */
export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    meetingId: text("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    clientName: text("client_name").notNull(),
    clientEmail: text("client_email").notNull(),
    clientPhone: text("client_phone"),
    note: text("note"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    /** "booked" | "cancelled" */
    status: text("status").notNull().default("booked"),
    /** sha256 of the client's cancel link secret */
    cancelHash: text("cancel_hash").notNull(),
    reminderDaySentAt: timestamp("reminder_day_sent_at", { withTimezone: true }),
    reminderHourSentAt: timestamp("reminder_hour_sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("bookings_owner_starts_idx").on(t.ownerId, t.startsAt), index("bookings_starts_idx").on(t.startsAt)],
);

export type Booking = typeof bookings.$inferSelect;
