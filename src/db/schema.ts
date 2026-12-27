import { boolean, integer, jsonb, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

/** Every generated / edited image produced by PixelForge AI. */
export const creations = pgTable("creations", {
  id: uuid("id").defaultRandom().primaryKey(),
  title: varchar("title", { length: 200 }).notNull(),
  prompt: text("prompt").notNull(),
  negativePrompt: text("negative_prompt"),
  task: varchar("task", { length: 40 }).notNull(),
  model: varchar("model", { length: 120 }).notNull(),
  style: varchar("style", { length: 60 }),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  quality: varchar("quality", { length: 20 }),
  filePath: text("file_path").notNull(),
  mimeType: varchar("mime_type", { length: 60 }).notNull(),
  favorite: boolean("favorite").notNull().default(false),
  jobId: uuid("job_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Asynchronous generation jobs, polled by the UI via GET /api/jobs/{id}. */
export const jobs = pgTable("jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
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
});
