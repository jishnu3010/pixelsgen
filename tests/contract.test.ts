import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { makeJpeg, makePng, makeWebp } from "./helpers/image-bytes.ts";

// ---------------------------------------------------------------------------
// Import guard: parallel agents implement these modules. If a module is absent,
// fail with an explicit "module not yet implemented" diagnostic rather than a
// cryptic ESM resolution error.
// ---------------------------------------------------------------------------
async function load<T>(specifier: string): Promise<T> {
  try {
    return (await import(specifier)) as T;
  } catch (err) {
    throw new Error(`module not yet implemented (or failed to import): ${specifier} — ${String(err)}`);
  }
}

const originalCwd = process.cwd();
let tempRoot: string;

before(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pixelsgen-contract-"));
  // Local storage uses path.join(process.cwd(), "storage"); isolate all writes.
  process.chdir(tempRoot);
});

after(async () => {
  process.chdir(originalCwd);
  // On Windows, antivirus/indexer handles can keep temp files open for seconds (EBUSY).
  // Cleanup is best-effort after the test assertions have already passed.
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      await fs.rm(tempRoot, { recursive: true, force: true });
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EBUSY" || attempt === 9) {
        console.warn(`[cleanup] Could not remove ${tempRoot}: ${(err as Error).message}`);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
});

// ---------------------------------------------------------------------------
// 1. src/lib/http.ts
// ---------------------------------------------------------------------------
interface HttpModule {
  AppError: new (message: string, status?: number) => Error & { status: number };
  jsonError: (err: unknown) => Response;
  readText: (value: unknown, max: number) => string | undefined;
  parseSettings: (body: Record<string, unknown>) => {
    aspect: string; quality: string; count: number;
    model?: string; negativePrompt?: string; style?: string;
  };
  UUID_RE: RegExp;
}

test("http.ts: AppError, jsonError, readText, parseSettings, UUID_RE", async () => {
  const http = await load<HttpModule>("../src/lib/http.ts");

  // AppError
  const err = new http.AppError("Not allowed", 403);
  assert.ok(err instanceof Error);
  assert.equal(err.name, "AppError");
  assert.equal(err.status, 403);
  assert.equal(new http.AppError("Boom").status, 500);

  // jsonError
  const appRes = http.jsonError(err);
  assert.equal(appRes.status, 403);
  assert.deepEqual(await appRes.json(), { error: "Not allowed" });
  const genericRes = http.jsonError(new Error("SECRET_API_KEY=sk-leak"));
  assert.equal(genericRes.status, 500);
  assert.ok(!JSON.stringify(await genericRes.json()).includes("sk-leak"), "jsonError must not leak internal errors");

  // readText
  assert.equal(http.readText("  hello world  ", 50), "hello world");
  assert.equal(http.readText("   ", 50), undefined);
  assert.equal(http.readText(123, 50), undefined);
  assert.equal(http.readText(null, 50), undefined);
  assert.equal(http.readText("abcdefghij", 4), "abcd");

  // parseSettings
  const defaults = http.parseSettings({});
  assert.equal(defaults.aspect, "1:1");
  assert.equal(defaults.quality, "medium");
  assert.equal(defaults.count, 1);
  assert.equal(defaults.model, undefined);
  assert.equal(defaults.style, undefined);

  const parsed = http.parseSettings({
    aspectRatio: "16:9", quality: "high", count: 99,
    model: "  openai-gpt-image  ", negativePrompt: "  blurry  ", style: "ghibli",
  });
  assert.equal(parsed.aspect, "16:9");
  assert.equal(parsed.quality, "high");
  assert.equal(parsed.count, 4, "count must clamp to <= 4");
  assert.equal(parsed.model, "openai-gpt-image");
  assert.equal(parsed.negativePrompt, "blurry");
  assert.equal(parsed.style, "ghibli");
  assert.equal(http.parseSettings({ count: -5, aspectRatio: "bogus", quality: "bogus" }).count, 1);
  assert.equal(http.parseSettings({ count: -5, aspectRatio: "bogus", quality: "bogus" }).aspect, "1:1");
  assert.equal(http.parseSettings({ model: "auto", style: "none" }).model, undefined);
  assert.equal(http.parseSettings({ model: "auto", style: "none" }).style, undefined);

  // UUID_RE
  const valid = "123e4567-e89b-12d3-a456-426614174000";
  assert.equal(http.UUID_RE.test(valid), true);
  assert.equal(http.UUID_RE.test(valid.toUpperCase()), true);
  assert.equal(http.UUID_RE.test("not-a-uuid"), false);
  assert.equal(http.UUID_RE.test("123e4567-e89b-12d3-a456-42661417400"), false);
  assert.equal(http.UUID_RE.test(`{${valid}}`), false);
  assert.equal(http.UUID_RE.test("123e4567-e89b-12d3-a456-42661417400g"), false);
});

// ---------------------------------------------------------------------------
// 2. src/lib/prompt.ts
// ---------------------------------------------------------------------------
interface PromptModule {
  interpretPrompt: (
    text: string,
    opts: { hasImage: boolean; hasMask?: boolean; forcedStyle?: string; forcedRoute?: string },
  ) => {
    route: string;
    input: string;
    preserveSubject: boolean;
    output: string;
    task: string;
    enhancedPrompt: string;
    summary: string;
    styleId: string | null;
  };
}

test("prompt.ts: interpretPrompt routes all six task types", async () => {
  const { interpretPrompt } = await load<PromptModule>("../src/lib/prompt.ts");

  const cases: Array<{
    name: string; text: string;
    opts: { hasImage: boolean; hasMask?: boolean; forcedRoute?: string };
    route: string; input: string; preserve: boolean;
  }> = [
    { name: "generate", text: "A lighthouse at dusk", opts: { hasImage: false }, route: "generate", input: "text", preserve: false },
    { name: "edit", text: "Make the lighting warmer", opts: { hasImage: true }, route: "edit", input: "image", preserve: true },
    { name: "inpaint", text: "Put a small boat in the water", opts: { hasImage: true, hasMask: true }, route: "inpaint", input: "image+mask", preserve: true },
    { name: "background-remove", text: "Remove the background", opts: { hasImage: true }, route: "background-remove", input: "image", preserve: true },
    { name: "background-replace", text: "Replace the background with a sunny beach", opts: { hasImage: true }, route: "background-replace", input: "image", preserve: true },
    { name: "upscale", text: "Upscale this image 4x", opts: { hasImage: true }, route: "upscale", input: "image", preserve: true },
    { name: "forcedRoute", text: "Something ambiguous", opts: { hasImage: true, forcedRoute: "inpaint" }, route: "inpaint", input: "image", preserve: true },
  ];

  for (const c of cases) {
    const result = interpretPrompt(c.text, c.opts);
    assert.equal(result.route, c.route, `${c.name}: route`);
    assert.equal(result.input, c.input, `${c.name}: input`);
    assert.equal(result.preserveSubject, c.preserve, `${c.name}: preserveSubject`);
    assert.ok(result.task.length > 0, `${c.name}: task label`);
    assert.ok(result.summary.length > 0, `${c.name}: summary`);
    assert.ok(result.enhancedPrompt.length > 0, `${c.name}: enhancedPrompt`);
  }

  const inpaint = interpretPrompt("Put a small boat in the water", { hasImage: true, hasMask: true });
  assert.match(inpaint.enhancedPrompt, /masked/i, "inpaint prompt should mention the masked region");
});

// ---------------------------------------------------------------------------
// 3. src/lib/security.ts
// ---------------------------------------------------------------------------
interface SecurityModule {
  validateImageUpload: (
    bytes: Buffer, declaredMime: string, label: string,
  ) => { bytes: Buffer; mime: string; width: number; height: number } | Promise<{ bytes: Buffer; mime: string; width: number; height: number }>;
  sanitizeUpstreamError?: (msg: string) => string;
}

async function expectRejectedOrCorrectedMime(
  fn: SecurityModule["validateImageUpload"], bytes: Buffer, declaredMime: string, actualMime: string,
) {
  let result: { mime: string } | undefined;
  try {
    result = await fn(bytes, declaredMime, "test image");
  } catch {
    return; // rejection is the preferred behavior
  }
  assert.ok(result, "validateImageUpload must return a result or throw");
  assert.equal(result.mime, actualMime, "spoofed MIME must be stripped/corrected, never trusted");
}

test("security.ts: validateImageUpload accepts valid PNG/JPEG/WebP with true dimensions", async () => {
  const sec = await load<SecurityModule>("../src/lib/security.ts");
  const png = makePng(640, 480);
  const jpeg = makeJpeg(800, 600);
  const vp8 = makeWebp(320, 240, "vp8");

  for (const [name, bytes, mime, w, h] of [
    ["PNG", png, "image/png", 640, 480],
    ["JPEG", jpeg, "image/jpeg", 800, 600],
    ["WebP VP8", vp8, "image/webp", 320, 240],
  ] as const) {
    const out = await sec.validateImageUpload(bytes, mime, name);
    assert.equal(out.mime, mime, `${name}: mime`);
    assert.equal(out.width, w, `${name}: width`);
    assert.equal(out.height, h, `${name}: height`);
    assert.equal(out.bytes.length, bytes.length, `${name}: bytes preserved`);
  }
});

test("security.ts: validateImageUpload rejects spoofed MIME, oversized dimensions, pixels and bytes", async () => {
  const sec = await load<SecurityModule>("../src/lib/security.ts");

  await expectRejectedOrCorrectedMime(sec.validateImageUpload, makePng(64, 64), "image/jpeg", "image/png");
  await expectRejectedOrCorrectedMime(sec.validateImageUpload, makeJpeg(64, 64), "image/png", "image/jpeg");
  await expectRejectedOrCorrectedMime(sec.validateImageUpload, Buffer.from("not an image at all"), "image/png", "");

  // Dimension cap: width > 8192
  await assert.rejects(async () => sec.validateImageUpload(makePng(9000, 16), "image/png", "oversized width"));
  await assert.rejects(async () => sec.validateImageUpload(makeJpeg(16, 9000), "image/jpeg", "oversized height"));

  // Total pixel cap: 7000 x 7000 = 49 MP > 40 MP (each side <= 8192)
  await assert.rejects(async () => sec.validateImageUpload(makePng(7000, 7000), "image/png", "too many pixels"));

  // Byte cap: > 10 MB (valid PNG header + huge ancillary chunk)
  await assert.rejects(async () => sec.validateImageUpload(makePng(16, 16, 10 * 1024 * 1024), "image/png", "too many bytes"));
});

test("security.ts: sanitizeUpstreamError strips secrets, URLs and paths", async () => {
  const sec = await load<SecurityModule>("../src/lib/security.ts");
  assert.equal(typeof sec.sanitizeUpstreamError, "function", "sanitizeUpstreamError must be exported");
  const cleaned = sec.sanitizeUpstreamError!(
    "Failed at https://api.example.com/v1/key?token=sk-abc123 in /home/user/.env: Error: EACCES",
  );
  assert.ok(!cleaned.includes("https://api.example.com"), "URL leaked");
  assert.ok(!cleaned.includes("sk-abc123"), "secret leaked");
  assert.ok(!cleaned.includes("/home/user/.env"), "filesystem path leaked");
  assert.ok(cleaned.length > 0);
});

// ---------------------------------------------------------------------------
// 4. src/lib/auth.ts
// ---------------------------------------------------------------------------
interface AuthModule {
  hashPassword: (password: string) => Promise<string>;
  verifyPassword: (password: string, stored: string) => Promise<boolean>;
}

test("auth.ts: scrypt hashPassword/verifyPassword round-trip and failure cases", async () => {
  const auth = await load<AuthModule>("../src/lib/auth.ts");
  const password = "correct horse battery staple";
  const hash = await auth.hashPassword(password);
  assert.equal(typeof hash, "string");
  assert.ok(hash.length > 20, "hash must include salt + derived key");
  assert.ok(!hash.includes(password), "plaintext password must not appear in hash");
  const hash2 = await auth.hashPassword(password);
  assert.notEqual(hash, hash2, "each hash must use a fresh salt");

  assert.equal(await auth.verifyPassword(password, hash), true);
  assert.equal(await auth.verifyPassword("wrong password", hash), false);
  assert.equal(await auth.verifyPassword("", hash), false);

  for (const malformed of ["", "not-a-hash", "scrypt$bad$format", "$"]) {
    assert.equal(await auth.verifyPassword(password, malformed), false, `malformed hash "${malformed}" must return false`);
  }
});

// ---------------------------------------------------------------------------
// 5. src/lib/storage.ts
// ---------------------------------------------------------------------------
interface StorageModule {
  getStorageDriver?: () => "local" | "blob";
  putObject: (key: string, bytes: Buffer, mime: string) => Promise<{ key: string; url?: string }>;
  getObject: (key: string) => Promise<Buffer | null>;
  deleteObject: (key: string) => Promise<void>;
  publicUrl?: (key: string) => string | undefined;
  sanitizeKey?: (key: string) => string;
  isBlobNotFound?: (err: unknown) => boolean;
  listKeys?: (prefix: string) => Promise<string[]>;
}

test("storage.ts: local driver put/get/delete and key sanitization", async () => {
  delete process.env.BLOB_READ_WRITE_TOKEN;
  const storage = await load<StorageModule>("../src/lib/storage.ts");
  assert.equal(storage.getStorageDriver?.() ?? "local", "local");

  const bytes = makePng(8, 8);
  const key = "creations/11111111-1111-4111-8111-111111111111.png";
  const put = await storage.putObject(key, bytes, "image/png");
  assert.equal(put.key, key);
  const got = await storage.getObject(key);
  assert.ok(Buffer.isBuffer(got));
  assert.deepEqual(got, bytes);
  await storage.deleteObject(key);
  assert.equal(await storage.getObject(key), null);

  // Key sanitization: path traversal must never escape the storage root
  if (typeof storage.sanitizeKey === "function") {
    assert.ok(!storage.sanitizeKey("../secret.txt").includes(".."));
    assert.ok(!storage.sanitizeKey("/etc/passwd").startsWith("/"));
  }
  for (const hostile of ["../escape.png", "../../escape.png", "/escape.png"]) {
    try {
      await storage.putObject(hostile, bytes, "image/png");
    } catch {
      // Explicit rejection is fine.
    }
    await assert.rejects(fs.access(path.join(tempRoot, "escape.png")), "path traversal wrote outside storage root");
  }

  // Real @vercel/blob missing-key message (observed in production logs).
  if (typeof storage.isBlobNotFound === "function") {
    assert.equal(storage.isBlobNotFound(new Error("Vercel Blob: The requested blob does not exist")), true);
    assert.equal(storage.isBlobNotFound(new Error("404 Not Found")), true);
    assert.equal(storage.isBlobNotFound(new Error("Network timeout")), false);
  }
});

// ---------------------------------------------------------------------------
// 6. src/db/repository.ts — json-blob mode CRUD + userId isolation
// ---------------------------------------------------------------------------
interface RepoModule {
  repo: {
    mode: () => "postgres" | "json-blob";
    createUser: (v: { id: string; email: string; name: string; passwordHash: string }) => Promise<{ id: string; email: string; name: string }>;
    getUserByEmail: (email: string) => Promise<{ id: string } | null>;
    getUserById: (id: string) => Promise<{ id: string } | null>;
    createSession: (v: { id: string; userId: string; tokenHash: string; expiresAt: Date }) => Promise<void>;
    getSessionByHash: (tokenHash: string) => Promise<{ id: string; userId: string } | null>;
    deleteSession: (id: string) => Promise<void>;
    deleteUserSessions: (userId: string) => Promise<void>;
    createJob: (v: { id?: string; userId: string; type: string; status: string; progress: number; stage: string; prompt?: string; interpretation?: unknown }) => Promise<{ id: string; userId: string; status: string }>;
    updateJob: (id: string, patch: Record<string, unknown>) => Promise<{ id: string; status: string } | null>;
    getJob: (id: string) => Promise<{ id: string; userId: string; status: string; progress: number } | null>;
    createCreation: (v: Record<string, unknown>) => Promise<{ id: string; userId: string; title: string; filePath: string }>;
    getCreation: (id: string) => Promise<{ id: string; userId: string; title: string } | null>;
    listCreations: (filter: { userId?: string; q?: string; favorites?: boolean; task?: string; limit?: number; offset?: number }) => Promise<Array<{ id: string; userId: string; favorite?: boolean; title: string }>>;
    updateCreation: (id: string, patch: { title?: string; favorite?: boolean }) => Promise<{ id: string; title: string; favorite?: boolean } | null>;
    deleteCreation: (id: string) => Promise<boolean>;
  };
}

test("repository.ts: json-blob CRUD and userId isolation", async () => {
  const savedDbUrl = process.env.DATABASE_URL;
  const savedBlobToken = process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.DATABASE_URL;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  try {
    const { repo } = await load<RepoModule>("../src/db/repository.ts");
    assert.equal(repo.mode(), "json-blob");

    const userA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const userB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    await repo.createUser({ id: userA, email: "a@pixelsgen.test", name: "User A", passwordHash: "hash-a" });
    await repo.createUser({ id: userB, email: "b@pixelsgen.test", name: "User B", passwordHash: "hash-b" });
    assert.equal((await repo.getUserByEmail("a@pixelsgen.test"))?.id, userA);
    assert.equal((await repo.getUserById(userB))?.id, userB);

    // Sessions
    await repo.createSession({ id: "sess-1", userId: userA, tokenHash: "tok-hash-1", expiresAt: new Date(Date.now() + 60_000) });
    assert.equal((await repo.getSessionByHash("tok-hash-1"))?.userId, userA);
    await repo.deleteSession("sess-1");
    assert.equal(await repo.getSessionByHash("tok-hash-1"), null);

    // Jobs
    const job = await repo.createJob({ id: "job-1", userId: userA, type: "text-to-image", status: "queued", progress: 0, stage: "queued", prompt: "a lighthouse" });
    assert.equal(job.userId, userA);
    assert.equal((await repo.getJob("job-1"))?.status, "queued");
    const updated = await repo.updateJob("job-1", { status: "succeeded", progress: 100, stage: "done", resultIds: ["c-1"], error: null });
    assert.equal(updated?.status, "succeeded");
    assert.equal((await repo.getJob("job-1"))?.progress, 100);

    // Creations & isolation
    const creation = await repo.createCreation({
      id: "c-1", userId: userA, title: "Lighthouse", prompt: "a lighthouse",
      task: "generate", model: "openai-gpt-image", width: 1024, height: 1024,
      filePath: "creations/c-1.png", mimeType: "image/png",
    });
    assert.equal(creation.userId, userA);
    assert.equal((await repo.getCreation("c-1"))?.title, "Lighthouse");

    assert.equal((await repo.listCreations({ userId: userA })).length, 1);
    assert.equal((await repo.listCreations({ userId: userB })).length, 0, "user B must not see user A's creations");
    assert.equal((await repo.listCreations({ userId: userA, q: "LIGHTHOUSE" })).length, 1);
    assert.equal((await repo.listCreations({ userId: userA, q: "unrelated" })).length, 0);

    const patched = await repo.updateCreation("c-1", { title: "Lighthouse at dusk", favorite: true });
    assert.equal(patched?.title, "Lighthouse at dusk");
    assert.equal(patched?.favorite, true);
    assert.equal((await repo.listCreations({ userId: userA, favorites: true })).length, 1);

    assert.equal(await repo.deleteCreation("c-1"), true);
    assert.equal(await repo.deleteCreation("c-1"), false);
    assert.equal((await repo.listCreations({ userId: userA })).length, 0);

    // Duplicate emails must be rejected atomically.
    await assert.rejects(
      async () => repo.createUser({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab", email: "A@PIXELSGEN.TEST", name: "Dup", passwordHash: "hash-dup" }),
      /EMAIL_TAKEN/,
    );

    // Concurrent writes must not lose each other (entity-scoped keys, no shared state.json).
    await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        repo.createCreation({
          id: `concurrent-${i}`, userId: userA, title: `Concurrent ${i}`, prompt: "parallel",
          task: "generate", model: "test-model", width: 64, height: 64,
          filePath: `creations/concurrent-${i}.png`, mimeType: "image/png",
        }),
      ),
    );
    assert.equal((await repo.listCreations({ userId: userA })).length, 6);

    // Entity-scoped records must be durable in local storage.
    const storage = await load<StorageModule>("../src/lib/storage.ts");
    assert.ok(storage.listKeys, "storage.listKeys must exist");
    const keys = await storage.listKeys("db");
    assert.ok(keys.some((k) => k.endsWith("/users/" + userA + ".json")), "user record must be persisted via putObject");
  } finally {
    if (savedDbUrl === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = savedDbUrl;
    if (savedBlobToken === undefined) delete process.env.BLOB_READ_WRITE_TOKEN; else process.env.BLOB_READ_WRITE_TOKEN = savedBlobToken;
  }
});

// ---------------------------------------------------------------------------
// 7. src/lib/models.ts — no-fake behavior
// ---------------------------------------------------------------------------
interface ModelsModule {
  getModelStatuses: () => Array<{ id: string; available: boolean; reason: string; adapter: string; requiredEnv: string[] }>;
  resolveModel: (category: string, requested?: string) => { id: string; available: boolean };
}

test("models.ts: no model is available without real providers; resolveModel throws 503", async () => {
  const envKeys = [
    "OPENAI_API_KEY", "INFERENCE_URL", "HF_SPACE_URL", "HF_TOKEN",
    "LOCAL_DIFFUSERS_URL", "LOCAL_SEGMENTATION_URL", "LOCAL_UPSCALER_URL", "LOCAL_FACE_URL",
  ];
  const saved: Record<string, string | undefined> = {};
  for (const k of envKeys) { saved[k] = process.env[k]; delete process.env[k]; }
  try {
    const models = await load<ModelsModule>("../src/lib/models.ts");
    const statuses = models.getModelStatuses();
    assert.ok(statuses.length > 0, "model registry must not be empty");
    const available = statuses.filter((m) => m.available);
    assert.deepEqual(available.map((m) => m.id), [], "no model may be marked available without real config/checkpoints");
    for (const m of statuses) {
      assert.ok(m.reason.length > 0, `unavailable model ${m.id} must give an explicit reason`);
    }
    await assert.rejects(
      async () => models.resolveModel("text-to-image"),
      (e: unknown) => (e as { status?: number }).status === 503,
      "resolveModel must throw AppError(503) rather than fabricate an available model",
    );
  } finally {
    for (const k of envKeys) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  }
});
