# PIXELSGEN — Shared Engineering Contracts (Agent 0)

All specialist agents MUST conform to these contracts. File ownership is exclusive; never edit files owned by another agent. Report any required contract change to Agent 0 instead of changing shared signatures.

## Product
- Name: **PIXELSGEN** (replace all PixelForge / PixelForge AI branding).
- Root: `C:\Users\jishn\Downloads\build-pixelforge-ai-platform`
- Stack: Next.js 16 App Router, React 19, TypeScript 5.9, Tailwind 4, Drizzle + `pg`, Node 24.
- Budget: ₹0. No paid API keys or paid cloud resources may be required for core operation.

## 1. Storage contract — `src/lib/storage.ts` (Agent 5)
```ts
export type StorageDriver = "local" | "blob";
export function getStorageDriver(): StorageDriver; // "blob" if BLOB_READ_WRITE_TOKEN set, else "local"
export async function putObject(key: string, bytes: Buffer, mime: string): Promise<{ key: string; url?: string }>;
export async function createObject(key: string, bytes: Buffer, mime: string): Promise<{ key: string; url?: string }>;
export async function getObject(key: string): Promise<Buffer | null>;
export async function deleteObject(key: string): Promise<void>;
export async function listKeys(prefix: string): Promise<string[]>;
export function publicUrl(key: string): string | undefined; // blob public URL if available
export function isBlobNotFound(err: unknown): boolean;
```
Keys: `creations/<uuid>.png`, `db/<VERCEL_ENV>/...`. On `local`, root = `path.join(process.cwd(), "storage")`. Keys must be sanitized (no `..`, no leading `/`).

## 2. Repository contract — `src/db/repository.ts` (Agent 5)
Types `UserRow`, `SessionRow`, `JobRow`, `CreationRow` mirror `src/db/schema.ts` (with `createdAt: Date`, `updatedAt: Date`). Signature:
```ts
export const repo: {
  mode(): "postgres" | "json-blob";
  // users
  createUser(v: { id: string; email: string; name: string; passwordHash: string }): Promise<UserRow>;
  getUserByEmail(email: string): Promise<UserRow | null>;
  getUserById(id: string): Promise<UserRow | null>;
  // sessions
  createSession(v: { id: string; userId: string; tokenHash: string; expiresAt: Date }): Promise<void>;
  getSessionByHash(tokenHash: string): Promise<SessionRow | null>;
  deleteSession(id: string): Promise<void>;
  deleteUserSessions(userId: string): Promise<void>;
  // jobs
  createJob(v: { id?: string; userId: string; type: string; status: string; progress: number; stage: string; prompt?: string; interpretation?: unknown }): Promise<JobRow>;
  updateJob(id: string, patch: Partial<{ status: string; progress: number; stage: string; resultIds: string[]; error: string | null; updatedAt: Date }>): Promise<JobRow | null>;
  getJob(id: string): Promise<JobRow | null>;
  // creations
  createCreation(v: { id?: string; userId: string; title: string; prompt: string; negativePrompt?: string | null; task: string; model: string; style?: string | null; width: number; height: number; quality?: string | null; filePath: string; mimeType: string; favorite?: boolean; jobId?: string | null }): Promise<CreationRow>;
  getCreation(id: string): Promise<CreationRow | null>;
  listCreations(filter: { userId?: string; q?: string; favorites?: boolean; task?: string; limit?: number; offset?: number }): Promise<CreationRow[]>;
  updateCreation(id: string, patch: Partial<{ title: string; favorite: boolean }>): Promise<CreationRow | null>;
  deleteCreation(id: string): Promise<boolean>;
};
```
- When `DATABASE_URL` is set → `postgres` driver (Drizzle + `pg`, lazy pool; never throw at module import).
- Otherwise → `json-blob` driver storing one JSON blob per entity under `db/<VERCEL_ENV>/` (`users/`, `emails/`, `sessions/`, `session-ids/`, `user-sessions/`, `jobs/`, `creations/`). Creates use `createObject` (atomic create-if-absent) so concurrent serverless invocations cannot lose updates; `listKeys` backs `listCreations` and `deleteUserSessions`. Persists via Vercel Blob (or local `storage/` in dev), with Preview and Production data isolated by `VERCEL_ENV`.
- `db/index.ts` must export `pool` lazily/optionally so `src/db/schema.ts` can stay for migrations.

## 3. Auth contract — `src/lib/auth.ts` (Agent 6)
```ts
export interface AuthUser { id: string; email: string; name: string; }
export async function getCurrentUser(): Promise<AuthUser | null>;
export async function requireUser(): Promise<AuthUser>; // throws AppError(401)
export async function hashPassword(password: string): Promise<string>; // scrypt + random salt
export async function verifyPassword(password: string, stored: string): Promise<boolean>; // timing-safe
export async function createSession(userId: string): Promise<string>; // sets HttpOnly cookie, returns raw token
export async function destroySession(): Promise<void>;
export function requireSameOrigin(req: Request): void; // CSRF guard for mutating calls
```
Cookie name `pixelsgen_session`, HttpOnly, SameSite=Lax, Secure in production, 30-day expiry. Store only SHA-256 hash of token in DB. `AUTH_SECRET` required in production (fallback dev secret otherwise). Sessions signed HMAC-SHA256.
API routes: `POST /api/auth/register`, `POST /api/auth/signin`, `POST /api/auth/signout`, `GET /api/auth/me`.
All generation endpoints and gallery/job routes require auth and enforce `userId` ownership (404 for another user's resource). `/api/health`, `/api/models`, `/api/interpret`, `/api/auth/*` are public. Rate limits and quota checks on generation/auth endpoints.

## 4. Security contract — `src/lib/security.ts`, `src/lib/rate-limit.ts` (Agent 6)
- `validateImageUpload(bytes: Buffer, declaredMime: string, label: string): { bytes: Buffer; mime: string; width: number; height: number }` — magic-byte signature check (PNG/JPEG/WebP), dimension cap ≤ 8192 px, total pixels ≤ 40 MP, byte cap 10 MB; strips/rejects spoofed MIME. Pure TypeScript header parsing (no native deps).
- `sanitizeUpstreamError(msg: string): string` — strip URLs, keys, filesystem paths, stack traces; generic user-facing messages.
- `checkRateLimit(key: string, opts?: { limit: number; windowMs: number }): { allowed: boolean; remaining: number; retryAfter: number }` — in-memory + optional `RATE_LIMIT_*` env; DB/Blob-backed when practical.
- Security headers in `next.config.ts` (Agent 7): `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, `Strict-Transport-Security` (prod), CSP compatible with Next.js inline styles/scripts.

## 5. Inference provider contract
### TypeScript — `src/lib/providers.ts` (Agent 2) & `src/lib/models.ts` (Agent 3)
```ts
export interface GeneratedImage { bytes: Buffer; mime: string; }
export type InferenceOperation = "text-to-image" | "image-to-image" | "inpaint" | "background-remove" | "upscale" | "restore" | "face-enhance";
export async function runInference(opts: {
  operation: InferenceOperation;
  model: ModelStatus;
  prompt: string;
  negativePrompt?: string;
  image?: { bytes: Buffer; mime: string };
  mask?: { bytes: Buffer; mime: string };
  size: string;      // "1024x1024"
  steps?: number;
  seed?: number;
}): Promise<GeneratedImage[]>;
```
`ModelAdapter = "openai-images" | "http-worker" | "hf-zerogpu"` (unimplemented adapters must not be listed as available).
- `openai-images`: existing OpenAI Images adapter (paid, opt-in via `OPENAI_API_KEY`); sanitize upstream errors.
- `http-worker`: POST `${INFERENCE_URL}/infer` with JSON:
  `{ operation, prompt, negativePrompt?, image?: base64, imageMime?, mask?: base64, width, height, steps?, seed? }`
  Expects `{ images: [{ base64: string, mime: string }] }`. Timeout via AbortSignal (default 240 s).
- `hf-zerogpu`: POST `${HF_SPACE_URL}/call/infer` with same JSON body, optional `Authorization: Bearer ${HF_TOKEN}`; expects Gradio response `{"data": [ ... ]}` with base64 PNG string(s) or object; implement robust parser.
- Never fabricate images; throw `AppError(503, ...)` with clear reason when no provider is configured.

### Python — `inference/contract.py` (Agent 3), implemented by `inference/engine.py` (Agent 3) and `inference/cv_engine.py` (Agent 4)
```python
def infer(
    operation: str,
    prompt: str = "",
    negative_prompt: str | None = None,
    image_b64: str | None = None,
    mask_b64: str | None = None,
    width: int = 1024,
    height: int = 1024,
    steps: int | None = None,
    seed: int | None = None,
) -> list[tuple[bytes, str]]:  # list of (png_bytes, "image/png")
```
`inference/api_app.py` (Agent 4, FastAPI) and `inference/zerogpu_app.py` (Agent 3, Gradio `@spaces.GPU`) expose this contract.

## 6. Job lifecycle contract — `src/lib/creations.ts` (Agent 2)
- Uses `repo` from `src/db/repository.ts`, `putObject` from `src/lib/storage.ts`, `runInference` from `src/lib/providers.ts`, `requireUser` for ownership.
- `startPlan(plan)` inserts a job with `userId` and schedules bounded `after()` execution; adds AbortSignal timeout (default 240 s), progress updates, sanitized error on failure, `timeout` status if exceeded.
- `serializeCreation()` returns `url: "/api/gallery/<id>/file"` and `downloadUrl: "...?download=1"`.
- Gallery/file routes enforce `userId` ownership; file route reads via `getObject(row.filePath)` (or redirects to if `publicUrl` available) and streams bytes with safe headers.

## 7. Frontend contract (Agent 1)
- Keep existing visual design and studio routing; rename all branding to PIXELSGEN.
- Use existing API shapes: `202 { id }` job responses, `GET /api/jobs/<id>` returning job with `status`, `progress`, `stage`, `resultIds`, `error`, `GET /api/gallery` returning `{ creations: [...] }`, `GET /api/models` returning `{ models: [...] }`.
- Add auth UI: `/signin` functional register/sign-in, navbar account menu + sign-out, unauthenticated guard in studio.
- `useJob` polling must have max attempts / timeout (e.g. 180 s) and surface `job.error`.
- All advertised tools must reflect actual model availability (`/api/models`).
- `public/samples/*.jpg` must exist for all 8 paths in `src/lib/samples.ts` (generate artwork with `scripts/generate-samples.py`, Pillow available).

## 8. Package/dependency ownership (Agent 7)
- `package.json`, `package-lock.json`, `vercel.json`, `next.config.ts`, `.env.example`, `.gitignore`, `README.md`, `DEPLOYMENT.md`, `PROJECT_EXECUTION.md`, `.github/workflows/**`.
- Add: `@vercel/blob`, `tsx` (dev), `vercel` invoked via `npx` (not committed as dependency).
- Scripts: `dev`, `build`, `start`, `lint`, `typecheck`, `test` (`tsx --test tests/*.test.ts`), `test:smoke`.

## 9. QA contract (Agent 8)
- `tests/**`, `scripts/verify-*.py`.
- Never report unexecuted tests as passed. Record exact commands and results.
