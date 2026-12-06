import { bigint, boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  /** "free" | "pro" — see config/product.config.ts */
  plan: text("plan").notNull().default("free"),
  locale: text("locale").notNull().default("he"),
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

export type User = typeof users.$inferSelect;
export type Recording = typeof recordings.$inferSelect;
export type Meeting = typeof meetings.$inferSelect;
