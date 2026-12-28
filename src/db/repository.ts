import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { createObject, deleteObject, getObject, listKeys, putObject } from "@/lib/storage";
import { creations, jobs, sessions, users, type CreationRow, type JobRow, type SessionRow, type UserRow } from "./schema";

export type { UserRow, SessionRow, JobRow, CreationRow };

export type RepoMode = "postgres" | "json-blob";

function toDate(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") {
    const d = new Date(value);
    if (Number.isFinite(d.getTime())) return d;
  }
  return new Date();
}

/**
 * Entity-scoped keys keep every record in its own JSON blob. Unlike a single
 * shared `db/state.json`, concurrent serverless requests cannot clobber each
 * other's writes (no lost-update races across Vercel lambda instances).
 * `VERCEL_ENV` also isolates Preview data from Production data.
 */
function envScope(): string {
  const raw = process.env.VERCEL_ENV || process.env.NODE_ENV || "local";
  return raw.replace(/[^a-z0-9-]/gi, "").toLowerCase() || "local";
}

function keyPrefix(): string {
  return `db/${envScope()}`;
}

function keyId(value: string): string {
  return /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : createHash("sha256").update(value).digest("hex");
}

function emailIndexHash(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

function isKeyExistsError(err: unknown): boolean {
  if (!err) return false;
  const code = (err as NodeJS.ErrnoException).code;
  const message = err instanceof Error ? err.message : String(err);
  return code === "EEXIST" || /already exists|conflict/i.test(message);
}

async function readJson<T>(key: string): Promise<T | null> {
  const bytes = await getObject(key);
  if (!bytes) return null;
  try {
    return JSON.parse(bytes.toString("utf8")) as T;
  } catch {
    return null;
  }
}

async function writeJson(key: string, value: unknown): Promise<void> {
  await putObject(key, Buffer.from(JSON.stringify(value), "utf8"), "application/json");
}

async function createJson(key: string, value: unknown): Promise<void> {
  await createObject(key, Buffer.from(JSON.stringify(value), "utf8"), "application/json");
}

function normalizeUser(row: UserRow): UserRow {
  return { ...row, createdAt: toDate(row.createdAt) };
}

function normalizeSession(row: SessionRow): SessionRow {
  return { ...row, expiresAt: toDate(row.expiresAt), createdAt: toDate(row.createdAt) };
}

function normalizeJob(row: JobRow): JobRow {
  return {
    ...row,
    resultIds: Array.isArray(row.resultIds) ? row.resultIds : [],
    createdAt: toDate(row.createdAt),
    updatedAt: toDate(row.updatedAt),
  };
}

function normalizeCreation(row: CreationRow): CreationRow {
  return { ...row, createdAt: toDate(row.createdAt) };
}

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const index = cursor++;
        out[index] = await fn(items[index]);
      }
    }),
  );
  return out;
}

// ---------------------------------------------------------------------------
// json-blob driver (default on ₹0 Vercel Hobby with Blob, or local dev)
// ---------------------------------------------------------------------------

async function deleteSessionByTokenHash(tokenHash: string): Promise<void> {
  const safeHash = keyId(tokenHash);
  const sessionKey = `${keyPrefix()}/sessions/${safeHash}.json`;
  const session = await readJson<SessionRow>(sessionKey);
  await Promise.all([
    deleteObject(sessionKey),
    ...(session
      ? [
          deleteObject(`${keyPrefix()}/session-ids/${keyId(session.id)}.json`),
          deleteObject(`${keyPrefix()}/user-sessions/${keyId(session.userId)}/${keyId(session.id)}.json`),
        ]
      : []),
  ]);
}

const jsonBlobRepo = {
  mode: (): RepoMode => "json-blob",

  async createUser(v: { id: string; email: string; name: string; passwordHash: string }): Promise<UserRow> {
    const email = v.email.trim().toLowerCase();
    const id = keyId(v.id || randomUUID());
    const row: UserRow = {
      id,
      email,
      name: v.name ?? null,
      passwordHash: v.passwordHash,
      createdAt: new Date(),
    };
    const emailKey = `${keyPrefix()}/emails/${emailIndexHash(email)}.json`;
    try {
      // Atomic create-if-absent prevents duplicate accounts under concurrent signups.
      await createJson(emailKey, { userId: id });
    } catch (err) {
      if (isKeyExistsError(err)) throw new Error("EMAIL_TAKEN");
      throw err;
    }
    try {
      await createJson(`${keyPrefix()}/users/${id}.json`, row);
    } catch (err) {
      await deleteObject(emailKey).catch(() => {});
      throw err;
    }
    return { ...row };
  },
  async getUserByEmail(email: string): Promise<UserRow | null> {
    const link = await readJson<{ userId: string }>(`${keyPrefix()}/emails/${emailIndexHash(email)}.json`);
    if (!link?.userId) return null;
    return jsonBlobRepo.getUserById(link.userId);
  },
  async getUserById(id: string): Promise<UserRow | null> {
    const row = await readJson<UserRow>(`${keyPrefix()}/users/${keyId(id)}.json`);
    return row ? normalizeUser(row) : null;
  },

  async createSession(v: { id: string; userId: string; tokenHash: string; expiresAt: Date }): Promise<void> {
    const id = keyId(v.id || randomUUID());
    const tokenHash = keyId(v.tokenHash);
    const row: SessionRow = {
      id,
      userId: v.userId,
      tokenHash,
      expiresAt: toDate(v.expiresAt),
      createdAt: new Date(),
    };
    await createJson(`${keyPrefix()}/sessions/${tokenHash}.json`, row);
    await createJson(`${keyPrefix()}/session-ids/${id}.json`, { tokenHash });
    await createJson(`${keyPrefix()}/user-sessions/${keyId(v.userId)}/${id}.json`, { id, tokenHash });
  },
  async getSessionByHash(tokenHash: string): Promise<SessionRow | null> {
    const row = await readJson<SessionRow>(`${keyPrefix()}/sessions/${keyId(tokenHash)}.json`);
    return row ? normalizeSession(row) : null;
  },
  async deleteSession(id: string): Promise<void> {
    const link = await readJson<{ tokenHash: string }>(`${keyPrefix()}/session-ids/${keyId(id)}.json`);
    if (!link?.tokenHash) return;
    await deleteSessionByTokenHash(link.tokenHash);
  },
  async deleteUserSessions(userId: string): Promise<void> {
    const keys = await listKeys(`${keyPrefix()}/user-sessions/${keyId(userId)}`);
    const links = await mapLimited(keys, 12, (key) => readJson<{ tokenHash: string }>(key));
    await mapLimited(links, 12, async (link) => {
      if (link?.tokenHash) await deleteSessionByTokenHash(link.tokenHash);
    });
  },

  async createJob(v: {
    id?: string;
    userId: string;
    type: string;
    status: string;
    progress: number;
    stage: string;
    prompt?: string;
    interpretation?: unknown;
  }): Promise<JobRow> {
    const now = new Date();
    const row: JobRow = {
      id: keyId(v.id || randomUUID()),
      userId: v.userId,
      type: v.type,
      status: v.status,
      progress: v.progress,
      stage: v.stage,
      prompt: v.prompt ?? null,
      interpretation: (v.interpretation as JobRow["interpretation"]) ?? null,
      resultIds: [],
      error: null,
      createdAt: now,
      updatedAt: now,
    };
    await createJson(`${keyPrefix()}/jobs/${row.id}.json`, row);
    return { ...row };
  },
  async updateJob(id: string, patch: Partial<{ status: string; progress: number; stage: string; resultIds: string[]; error: string | null; updatedAt: Date }>): Promise<JobRow | null> {
    const key = `${keyPrefix()}/jobs/${keyId(id)}.json`;
    const row = await readJson<JobRow>(key);
    if (!row) return null;
    const updated = normalizeJob({ ...row, ...patch, updatedAt: patch.updatedAt ? toDate(patch.updatedAt) : new Date() });
    await writeJson(key, updated);
    return { ...updated };
  },
  async getJob(id: string): Promise<JobRow | null> {
    const row = await readJson<JobRow>(`${keyPrefix()}/jobs/${keyId(id)}.json`);
    return row ? normalizeJob(row) : null;
  },

  async createCreation(v: {
    id?: string;
    userId: string;
    title: string;
    prompt: string;
    negativePrompt?: string | null;
    task: string;
    model: string;
    style?: string | null;
    width: number;
    height: number;
    quality?: string | null;
    filePath: string;
    mimeType: string;
    favorite?: boolean;
    jobId?: string | null;
  }): Promise<CreationRow> {
    const row: CreationRow = {
      id: keyId(v.id || randomUUID()),
      userId: v.userId,
      title: v.title,
      prompt: v.prompt,
      negativePrompt: v.negativePrompt ?? null,
      task: v.task,
      model: v.model,
      style: v.style ?? null,
      width: v.width,
      height: v.height,
      quality: v.quality ?? null,
      filePath: v.filePath,
      mimeType: v.mimeType,
      favorite: Boolean(v.favorite),
      jobId: v.jobId ?? null,
      createdAt: new Date(),
    };
    await createJson(`${keyPrefix()}/creations/${row.id}.json`, row);
    return { ...row };
  },
  async getCreation(id: string): Promise<CreationRow | null> {
    const row = await readJson<CreationRow>(`${keyPrefix()}/creations/${keyId(id)}.json`);
    return row ? normalizeCreation(row) : null;
  },
  async listCreations(filter: { userId?: string; q?: string; favorites?: boolean; task?: string; limit?: number; offset?: number }): Promise<CreationRow[]> {
    const keys = await listKeys(`${keyPrefix()}/creations`);
    let rows = (await mapLimited(keys, 12, (key) => readJson<CreationRow>(key)))
      .filter((row): row is CreationRow => Boolean(row))
      .map(normalizeCreation);
    if (filter.userId) rows = rows.filter((c) => c.userId === filter.userId);
    if (filter.favorites) rows = rows.filter((c) => c.favorite);
    if (filter.task) rows = rows.filter((c) => c.task === filter.task);
    if (filter.q) {
      const q = filter.q.trim().toLowerCase();
      rows = rows.filter((c) => `${c.title} ${c.prompt} ${c.task} ${c.model}`.toLowerCase().includes(q));
    }
    rows.sort((a, b) => toDate(b.createdAt).getTime() - toDate(a.createdAt).getTime());
    const offset = Math.max(0, filter.offset ?? 0);
    const limit = Math.max(1, Math.min(200, filter.limit ?? 60));
    return rows.slice(offset, offset + limit);
  },
  async updateCreation(id: string, patch: Partial<{ title: string; favorite: boolean }>): Promise<CreationRow | null> {
    const key = `${keyPrefix()}/creations/${keyId(id)}.json`;
    const row = await readJson<CreationRow>(key);
    if (!row) return null;
    const updated = normalizeCreation({ ...row, ...patch });
    await writeJson(key, updated);
    return { ...updated };
  },
  async deleteCreation(id: string): Promise<boolean> {
    const key = `${keyPrefix()}/creations/${keyId(id)}.json`;
    const row = await readJson<CreationRow>(key);
    if (!row) return false;
    await deleteObject(key);
    return true;
  },
};

// ---------------------------------------------------------------------------
// postgres driver (Drizzle + pg, lazily initialized)
// ---------------------------------------------------------------------------

let pgDb: ReturnType<typeof drizzle> | null = null;
function getPgDb() {
  if (!pgDb) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not configured.");
    const pool = new pg.Pool({
      connectionString,
      max: 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      ssl: /sslmode=require|neon\.tech/i.test(connectionString) ? { rejectUnauthorized: false } : undefined,
    });
    pgDb = drizzle(pool);
  }
  return pgDb;
}

const postgresRepo = {
  mode: (): RepoMode => "postgres",

  async createUser(v: { id: string; email: string; name: string; passwordHash: string }): Promise<UserRow> {
    const [row] = await getPgDb().insert(users).values({
      id: v.id || randomUUID(),
      email: v.email.trim().toLowerCase(),
      name: v.name ?? null,
      passwordHash: v.passwordHash,
    }).returning();
    return row;
  },
  async getUserByEmail(email: string): Promise<UserRow | null> {
    const [row] = await getPgDb().select().from(users).where(eq(users.email, email.trim().toLowerCase())).limit(1);
    return row ?? null;
  },
  async getUserById(id: string): Promise<UserRow | null> {
    const [row] = await getPgDb().select().from(users).where(eq(users.id, id)).limit(1);
    return row ?? null;
  },

  async createSession(v: { id: string; userId: string; tokenHash: string; expiresAt: Date }): Promise<void> {
    await getPgDb().insert(sessions).values({
      id: v.id || randomUUID(),
      userId: v.userId,
      tokenHash: v.tokenHash,
      expiresAt: toDate(v.expiresAt),
    });
  },
  async getSessionByHash(tokenHash: string): Promise<SessionRow | null> {
    const [row] = await getPgDb().select().from(sessions).where(eq(sessions.tokenHash, tokenHash)).limit(1);
    return row ?? null;
  },
  async deleteSession(id: string): Promise<void> {
    await getPgDb().delete(sessions).where(eq(sessions.id, id));
  },
  async deleteUserSessions(userId: string): Promise<void> {
    await getPgDb().delete(sessions).where(eq(sessions.userId, userId));
  },

  async createJob(v: {
    id?: string;
    userId: string;
    type: string;
    status: string;
    progress: number;
    stage: string;
    prompt?: string;
    interpretation?: unknown;
  }): Promise<JobRow> {
    const [row] = await getPgDb().insert(jobs).values({
      id: v.id || randomUUID(),
      userId: v.userId,
      type: v.type,
      status: v.status,
      progress: v.progress,
      stage: v.stage,
      prompt: v.prompt ?? null,
      interpretation: (v.interpretation as JobRow["interpretation"]) ?? null,
    }).returning();
    return row;
  },
  async updateJob(id: string, patch: Partial<{ status: string; progress: number; stage: string; resultIds: string[]; error: string | null; updatedAt: Date }>): Promise<JobRow | null> {
    const [row] = await getPgDb().update(jobs).set({ ...patch, updatedAt: patch.updatedAt ? toDate(patch.updatedAt) : new Date() }).where(eq(jobs.id, id)).returning();
    return row ?? null;
  },
  async getJob(id: string): Promise<JobRow | null> {
    const [row] = await getPgDb().select().from(jobs).where(eq(jobs.id, id)).limit(1);
    return row ?? null;
  },

  async createCreation(v: {
    id?: string;
    userId: string;
    title: string;
    prompt: string;
    negativePrompt?: string | null;
    task: string;
    model: string;
    style?: string | null;
    width: number;
    height: number;
    quality?: string | null;
    filePath: string;
    mimeType: string;
    favorite?: boolean;
    jobId?: string | null;
  }): Promise<CreationRow> {
    const [row] = await getPgDb().insert(creations).values({
      id: v.id || randomUUID(),
      userId: v.userId,
      title: v.title,
      prompt: v.prompt,
      negativePrompt: v.negativePrompt ?? null,
      task: v.task,
      model: v.model,
      style: v.style ?? null,
      width: v.width,
      height: v.height,
      quality: v.quality ?? null,
      filePath: v.filePath,
      mimeType: v.mimeType,
      favorite: Boolean(v.favorite),
      jobId: v.jobId ?? null,
    }).returning();
    return row;
  },
  async getCreation(id: string): Promise<CreationRow | null> {
    const [row] = await getPgDb().select().from(creations).where(eq(creations.id, id)).limit(1);
    return row ?? null;
  },
  async listCreations(filter: { userId?: string; q?: string; favorites?: boolean; task?: string; limit?: number; offset?: number }): Promise<CreationRow[]> {
    const conditions = [];
    if (filter.userId) conditions.push(eq(creations.userId, filter.userId));
    if (filter.favorites) conditions.push(eq(creations.favorite, true));
    if (filter.task) conditions.push(eq(creations.task, filter.task));
    const offset = Math.max(0, filter.offset ?? 0);
    const limit = Math.max(1, Math.min(200, filter.limit ?? 60));
    const rows = await getPgDb().select().from(creations)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(creations.createdAt))
      .limit(limit)
      .offset(offset);
    // Simple application-level text filter (safe and driver-independent).
    if (filter.q) {
      const q = filter.q.trim().toLowerCase();
      return rows.filter((c) => `${c.title} ${c.prompt} ${c.task} ${c.model}`.toLowerCase().includes(q));
    }
    return rows;
  },
  async updateCreation(id: string, patch: Partial<{ title: string; favorite: boolean }>): Promise<CreationRow | null> {
    const [row] = await getPgDb().update(creations).set(patch).where(eq(creations.id, id)).returning();
    return row ?? null;
  },
  async deleteCreation(id: string): Promise<boolean> {
    const rows = await getPgDb().delete(creations).where(eq(creations.id, id)).returning({ id: creations.id });
    return rows.length > 0;
  },
};

type Repo = typeof jsonBlobRepo;

/** Picks the active repository driver at call time; never throws at module import. */
export const repo: Repo = {
  mode: () => (process.env.DATABASE_URL ? "postgres" : "json-blob"),
  createUser: (v) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).createUser(v),
  getUserByEmail: (email) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).getUserByEmail(email),
  getUserById: (id) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).getUserById(id),
  createSession: (v) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).createSession(v),
  getSessionByHash: (hash) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).getSessionByHash(hash),
  deleteSession: (id) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).deleteSession(id),
  deleteUserSessions: (userId) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).deleteUserSessions(userId),
  createJob: (v) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).createJob(v),
  updateJob: (id, patch) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).updateJob(id, patch),
  getJob: (id) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).getJob(id),
  createCreation: (v) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).createCreation(v),
  getCreation: (id) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).getCreation(id),
  listCreations: (filter) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).listCreations(filter),
  updateCreation: (id, patch) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).updateCreation(id, patch),
  deleteCreation: (id) => (repo.mode() === "postgres" ? postgresRepo : jsonBlobRepo).deleteCreation(id),
};
