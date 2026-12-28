import { boolean, index, integer, jsonb, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

/** Registered users. */
export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name"),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Server-side sessions (token hash stored, raw token only in cookie). */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId), index("sessions_expires_at_idx").on(table.expiresAt)],
);

/** Every generated / edited image produced by PIXELSGEN. */
export const creations = pgTable(
  "creations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 200 }).notNull(),
    prompt: text("prompt").notNull(),
    negativePrompt: text("negative_prompt"),
    task: varchar("task", { length: 40 }).notNull(),
    model: varchar("model", { length: 120 }).notNull(),
    style: varchar("style", { length: 60 }),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    quality: varchar("quality", { length: 20 }),
    // Storage key (e.g. creations/<uuid>.png) or legacy relative path.
    filePath: text("file_path").notNull(),
    mimeType: varchar("mime_type", { length: 60 }).notNull(),
    favorite: boolean("favorite").notNull().default(false),
    jobId: uuid("job_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("creations_user_id_idx").on(table.userId),
    index("creations_created_at_idx").on(table.createdAt),
    index("creations_user_fav_idx").on(table.userId, table.favorite),
  ],
);

/** Asynchronous generation jobs, polled by the UI via GET /api/jobs/{id}. */
export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 40 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("queued"),
    progress: integer("progress").notNull().default(0),
    stage: varchar("stage", { length: 120 }).notNull().default("Queued"),
    prompt: text("prompt"),
    interpretation: jsonb("interpretation"),
    resultIds: jsonb("result_ids").$type<string[]>().notNull().default([]),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("jobs_user_id_idx").on(table.userId), index("jobs_created_at_idx").on(table.createdAt)],
);

export type UserRow = typeof users.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type CreationRow = typeof creations.$inferSelect;
export type JobRow = typeof jobs.$inferSelect;
