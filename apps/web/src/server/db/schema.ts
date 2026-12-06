import { boolean, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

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

export type User = typeof users.$inferSelect;
export type Meeting = typeof meetings.$inferSelect;
