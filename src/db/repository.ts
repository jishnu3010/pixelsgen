import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { getObject, putObject } from "@/lib/storage";
import { creations, jobs, sessions, users, type CreationRow, type JobRow, type SessionRow, type UserRow } from "./schema";

export type { UserRow, SessionRow, JobRow, CreationRow };

export type RepoMode = "postgres" | "json-blob";

interface State {
  users: UserRow[];
  sessions: SessionRow[];
  jobs: JobRow[];
  creations: CreationRow[];
}

const STATE_KEY = "db/state.json";
const EMPTY_STATE = (): State => ({ users: [], sessions: [], jobs: [], creations: [] });

function toDate(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") {
    const d = new Date(value);
    if (Number.isFinite(d.getTime())) return d;
  }
  return new Date();
}

function hydrate(raw: unknown): State {
  const state = EMPTY_STATE();
  if (!raw || typeof raw !== "object") return state;
  const obj = raw as Partial<State>;
  state.users = Array.isArray(obj.users)
    ? obj.users.map((u) => ({ ...u, createdAt: toDate(u.createdAt) }))
    : [];
  state.sessions = Array.isArray(obj.sessions)
    ? obj.sessions.map((s) => ({ ...s, expiresAt: toDate(s.expiresAt), createdAt: toDate(s.createdAt) }))
    : [];
  state.jobs = Array.isArray(obj.jobs)
    ? obj.jobs.map((j) => ({
        ...j,
        resultIds: Array.isArray(j.resultIds) ? j.resultIds : [],
        createdAt: toDate(j.createdAt),
        updatedAt: toDate(j.updatedAt),
      }))
    : [];
  state.creations = Array.isArray(obj.creations)
    ? obj.creations.map((c) => ({ ...c, createdAt: toDate(c.createdAt) }))
    : [];
  return state;
}

function serialize(state: State): Buffer {
  return Buffer.from(JSON.stringify(state), "utf8");
}

/** Serializes read-modify-write cycles on the json-blob state file within this process. */
let mutex: Promise<unknown> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = mutex.then(fn, fn);
  mutex = next.catch(() => {});
  return next;
}

async function readState(): Promise<State> {
  const bytes = await getObject(STATE_KEY);
  if (!bytes) return EMPTY_STATE();
  try {
    return hydrate(JSON.parse(bytes.toString("utf8")));
  } catch {
    return EMPTY_STATE();
  }
}

async function writeState(state: State): Promise<void> {
  await putObject(STATE_KEY, serialize(state), "application/json");
}

async function mutateState<T>(fn: (state: State) => T | Promise<T>): Promise<T> {
  return withLock(async () => {
    const state = await readState();
    const result = await fn(state);
    await writeState(state);
    return result;
  });
}

// ---------------------------------------------------------------------------
// json-blob driver (default on ₹0 Vercel Hobby with Blob, or local dev)
// ---------------------------------------------------------------------------

const jsonBlobRepo = {
  mode: (): RepoMode => "json-blob",

  async createUser(v: { id: string; email: string; name: string; passwordHash: string }): Promise<UserRow> {
    return mutateState((state) => {
      const email = v.email.trim().toLowerCase();
      if (state.users.some((u) => u.email.toLowerCase() === email)) {
        throw new Error("EMAIL_TAKEN");
      }
      const row: UserRow = {
        id: v.id || randomUUID(),
        email,
        name: v.name ?? null,
        passwordHash: v.passwordHash,
        createdAt: new Date(),
      };
      state.users.push(row);
      return { ...row };
    });
  },
  async getUserByEmail(email: string): Promise<UserRow | null> {
    const state = await readState();
    const target = email.trim().toLowerCase();
    return state.users.find((u) => u.email.toLowerCase() === target) ?? null;
  },
  async getUserById(id: string): Promise<UserRow | null> {
    const state = await readState();
    return state.users.find((u) => u.id === id) ?? null;
  },

  async createSession(v: { id: string; userId: string; tokenHash: string; expiresAt: Date }): Promise<void> {
    await mutateState((state) => {
      state.sessions.push({
        id: v.id || randomUUID(),
        userId: v.userId,
        tokenHash: v.tokenHash,
        expiresAt: toDate(v.expiresAt),
        createdAt: new Date(),
      });
    });
  },
  async getSessionByHash(tokenHash: string): Promise<SessionRow | null> {
    const state = await readState();
    return state.sessions.find((s) => s.tokenHash === tokenHash) ?? null;
  },
  async deleteSession(id: string): Promise<void> {
    await mutateState((state) => {
      state.sessions = state.sessions.filter((s) => s.id !== id);
    });
  },
  async deleteUserSessions(userId: string): Promise<void> {
    await mutateState((state) => {
      state.sessions = state.sessions.filter((s) => s.userId !== userId);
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
    return mutateState((state) => {
      const now = new Date();
      const row: JobRow = {
        id: v.id || randomUUID(),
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
      state.jobs.push(row);
      return { ...row };
    });
  },
  async updateJob(id: string, patch: Partial<{ status: string; progress: number; stage: string; resultIds: string[]; error: string | null; updatedAt: Date }>): Promise<JobRow | null> {
    return mutateState((state) => {
      const row = state.jobs.find((j) => j.id === id);
      if (!row) return null;
      Object.assign(row, patch, { updatedAt: patch.updatedAt ? toDate(patch.updatedAt) : new Date() });
      return { ...row };
    });
  },
  async getJob(id: string): Promise<JobRow | null> {
    const state = await readState();
    return state.jobs.find((j) => j.id === id) ?? null;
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
    return mutateState((state) => {
      const row: CreationRow = {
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
        createdAt: new Date(),
      };
      state.creations.push(row);
      return { ...row };
    });
  },
  async getCreation(id: string): Promise<CreationRow | null> {
    const state = await readState();
    return state.creations.find((c) => c.id === id) ?? null;
  },
  async listCreations(filter: { userId?: string; q?: string; favorites?: boolean; task?: string; limit?: number; offset?: number }): Promise<CreationRow[]> {
    const state = await readState();
    let rows = state.creations.slice();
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
    return mutateState((state) => {
      const row = state.creations.find((c) => c.id === id);
      if (!row) return null;
      Object.assign(row, patch);
      return { ...row };
    });
  },
  async deleteCreation(id: string): Promise<boolean> {
    return mutateState((state) => {
      const before = state.creations.length;
      state.creations = state.creations.filter((c) => c.id !== id);
      return state.creations.length < before;
    });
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
