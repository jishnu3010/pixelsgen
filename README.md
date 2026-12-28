# PIXELSGEN

A dark-first AI creative studio built with **Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Framer Motion, and Lucide**. Generate, edit, inpaint, upscale, restore, and organise images in a private per-user library.

**Designed for ₹0 operation.** No paid API key, GPU server, or database subscription is required for core operation: inference runs through a self-hosted FastAPI worker or a free Hugging Face ZeroGPU Gradio Space, images persist in Vercel Blob (1 GB free), and data persists in Neon Postgres (free) or as a JSON blob in storage when no database is configured.

> **Honesty principle:** PIXELSGEN never fabricates images. Every model's real availability is published by `GET /api/models`, and a request whose provider is not configured returns HTTP 503 with a clear reason.

---

## Features

| Area | Behaviour |
| --- | --- |
| Landing page | Hero prompt, sample gallery with category filters, tools grid, how-it-works, feature overview, CTA |
| Create Image | Text-to-image with negative prompt, aspect ratio, quality, variations, style, model selection, progress, download |
| Edit Image | Upload, natural-language edit, painted mask inpainting, before/after comparison, favourite, reopen in editor |
| AI Styles | Style showcase and prompt-driven style transfer with side-by-side comparison |
| Background Editor | Background removal / replacement (capability depends on the configured worker model) |
| Logo & Poster Studios | Brief-driven raster PNG concept generation; **no SVG export** (no vectoriser configured) |
| Product Photography | Product brief applied to an uploaded product photo |
| Upscale / Restore / Face Enhance | Available only when a worker advertises the corresponding operation; otherwise 503 |
| My Creations / Favorites | Private library with search, task filter, favourite, details, download, delete, reopen |
| Settings | Live model registry with real availability and reasons |
| Accounts | Email + password registration and sign-in, HttpOnly session cookie, per-user ownership of jobs and creations |
| Health | `GET /api/health` returns `{ "ok": true }` for liveness/readiness checks |

Exact tool availability at runtime is driven by `GET /api/models` and the active inference provider(s). Unimplemented or unconfigured adapters are never advertised as ready.

---

## Architecture

```
.
├── src/
│   ├── app/
│   │   ├── (marketing)/          Landing, Explore, Tools, Pricing, Sign In
│   │   ├── studio/[tool]/        Studio workspace (one component, one route per tool)
│   │   ├── api/                  Route handlers (all generation routes require auth)
│   │   │   ├── generate/, edit/, inpaint/, upscale/
│   │   │   ├── background/remove/, background/replace/
│   │   │   ├── logo/generate/, poster/generate/
│   │   │   ├── jobs/[id]/        GET job status, progress, stage, resultIds, error
│   │   │   ├── gallery/          GET library; [id]/ PATCH/DELETE; [id]/file GET bytes
│   │   │   ├── models/           GET model registry + availability
│   │   │   ├── interpret/        POST prompt interpretation preview
│   │   │   ├── auth/             register, signin, signout, me
│   │   │   └── health/           GET health check
│   │   └── layout.tsx
│   ├── components/               UI primitives, layout, landing sections, studio controls
│   ├── hooks/useJob.ts           Bounded polling of GET /api/jobs/{id}
│   ├── services/api.ts           Typed client for all endpoints
│   ├── lib/
│   │   ├── storage.ts            putObject/getObject/deleteObject/publicUrl (local | blob)
│   │   ├── auth.ts               scrypt password hashing, HMAC-signed sessions, CSRF guard
│   │   ├── security.ts           magic-byte image validation, upstream error sanitisation
│   │   ├── rate-limit.ts         In-memory / env-configurable rate limiting
│   │   ├── models.ts             Model manifest, availability computation
│   │   ├── providers.ts          openai-images | http-worker | hf-zerogpu adapters
│   │   ├── prompt.ts             Prompt interpreter and route selection
│   │   ├── creations.ts          Job lifecycle, storage writes, ownership checks
│   │   ├── pipelines.ts          Request validation → interpretation → model → job
│   │   ├── http.ts               AppError, body readers, upload caps
│   │   └── studio-modes.ts       Shared mode / brief / format configuration
│   └── db/
│       ├── schema.ts             Drizzle schema (users, sessions, jobs, creations)
│       ├── repository.ts         repo facade (postgres | json-blob)
│       └── index.ts              Re-exports active `repo` facade and schema types
├── inference/                    Python inference worker (FastAPI + Gradio ZeroGPU)
│   ├── contract.py               Shared `infer(...)` signature
│   ├── engine.py                 Diffusers / restoration engine
│   ├── cv_engine.py              OpenCV / classical CV operations
│   ├── api_app.py                FastAPI server → POST /infer
│   ├── zerogpu_app.py            Gradio Space with @spaces.GPU → /call/infer
│   └── test_inference_contract.py
├── public/samples/               Original showcase artwork
├── storage/                      Local object storage (git-ignored)
├── checkpoints/                  Local model weights (git-ignored)
└── tests/                        Node tests, smoke suite, verification scripts
```

### Generation flow

1. Browser posts to an endpoint (e.g. `POST /api/generate`) and receives `202 { id }`.
2. The pipeline validates the request and uploaded image (magic bytes, ≤ 8192 px per side, ≤ 40 MP, ≤ 10 MB), runs the prompt interpreter, resolves an available model, and creates a job owned by the signed-in user. If no provider is configured it returns `503` immediately.
3. Work continues after the HTTP response using Next.js `after()` with an abort timeout (default 240 s), updating job `status`, `progress`, and `stage`.
4. `useJob` polls `GET /api/jobs/{id}` with a bounded attempt count (~180 s) and renders results or surfaces `job.error`.
5. Output PNGs are stored via `putObject("creations/<uuid>.png", ...)` and served through the authenticated `/api/gallery/<id>/file` route (or redirected to a Blob public URL when available).

### Inference operations

`runInference` in `src/lib/providers.ts` standardises on:
`text-to-image`, `image-to-image`, `inpaint`, `background-remove`, `upscale`, `restore`, `face-enhance`.

| Operation | Free worker requirement |
| --- | --- |
| `text-to-image` | SDXL Base 1.0 (`stabilityai/stable-diffusion-xl-base-1.0`, OpenRAIL++) |
| `image-to-image` | SDXL Base 1.0 img2img or Qwen Image Edit |
| `inpaint` | Qwen Image Edit (`Qwen/Qwen-Image-Edit`, Apache-2.0) |
| `background-remove` | BiRefNet (`ZhengPeng7/BiRefNet`, MIT, `trust_remote_code`) |
| `upscale` / `restore` | Real-ESRGAN x4plus (`xinntao/Real-ESRGAN` v0.1.0, BSD-3-Clause source) |
| `face-enhance` | **Unsupported** — GFPGAN excluded for non-commercial weight clauses; returns 503 |

---

## Quick start (local development)

Requirements: **Node.js 20+** (Node 24 recommended), npm, and Python 3.10+ if you want to run the local inference worker. PostgreSQL is **optional**.

```powershell
cp .env.example .env.local
# Generate AUTH_SECRET and paste it into .env.local (required in production):
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

npm ci
npm run dev
# http://localhost:3000
```

Without any inference provider configured the app still runs, you can register/sign in, browse the UI, and see honest *"not configured"* statuses in Settings; generation calls return 503.

### Environment variables

Copy `.env.example` → `.env.local`. All secrets stay server-side (never `NEXT_PUBLIC_*`).

| Variable | Required? | Purpose |
| --- | --- | --- |
| `AUTH_SECRET` | **Yes in production** | Random 32-byte hex used for session HMAC signing. Dev uses a fallback secret. |
| `DATABASE_URL` | No | Neon Free Postgres URL. Unset → entity-scoped `json-blob` driver (`db/<env>/*.json` in storage). |
| `BLOB_READ_WRITE_TOKEN` | No | Vercel Blob token (1 GB free). Unset → local `storage/` directory. |
| `INFERENCE_URL` | No | Base URL of self-hosted FastAPI worker (`POST ${INFERENCE_URL}/infer`). |
| `INFERENCE_API_KEY` | No | Optional bearer token for that worker. |
| `HF_SPACE_URL` | No | Base URL of a ZeroGPU Gradio Space (`POST ${HF_SPACE_URL}/call/infer`). |
| `HF_TOKEN` | No | Optional HF token (needed for private Spaces / higher ZeroGPU quota). |
| `OPENAI_API_KEY` | No | **Paid, opt-in only.** Enables the OpenAI Images adapter. |
| `OPENAI_IMAGE_MODEL` | No | Defaults to `gpt-image-1` when `OPENAI_API_KEY` is set. |
| `INFERENCE_TIMEOUT_MS` | No | Upstream timeout, default `240000` (240 s). |
| `MAX_UPLOAD_BYTES` | No | Upload cap, default `10485760` (10 MB); security hard cap also applies. |

### Storage and database modes

| `BLOB_READ_WRITE_TOKEN` | `DATABASE_URL` | Files | Metadata / users / jobs |
| --- | --- | --- | --- |
| unset | unset | `storage/` (local dev only) | `storage/db/<env>/*.json` (atomic create-if-absent per entity) |
| set | unset | Vercel Blob | `db/<env>/*.json` in Vercel Blob |
| unset | set | `storage/` | Neon / Postgres via Drizzle |
| set | set | Vercel Blob | Neon / Postgres via Drizzle |

> **Serverless caveat:** the local filesystem is ephemeral and not shared across Vercel functions. On Vercel, set `BLOB_READ_WRITE_TOKEN`; otherwise generated files and the JSON records will disappear between invocations. `DATABASE_URL` (Neon Free Postgres) is recommended for heavy multi-user traffic and richer queries; the entity-scoped JSON-blob fallback avoids lost updates via per-record keys and `VERCEL_ENV` isolation.

---

## Inference worker setup (₹0)

There are two free ways to provide real GPU inference. Set one or both; `src/lib/providers.ts` dispatches based on the configured adapter.

### Option A — Self-hosted FastAPI worker

Requires a machine with an NVIDIA GPU (your own hardware; no cloud GPU bill).

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r inference/requirements.txt

# Download weights into checkpoints/ per the model manifest below, then:
uvicorn inference.api_app:app --host 127.0.0.1 --port 8000
```

Set `INFERENCE_URL=http://127.0.0.1:8000` in `.env.local`. For a remote worker use an HTTPS URL and set `INFERENCE_API_KEY`. The worker implements the contract in `inference/contract.py`:

```python
infer(operation, prompt="", negative_prompt=None, image_b64=None, mask_b64=None,
      width=1024, height=1024, steps=None, seed=None) -> list[tuple[bytes, str]]
```

FastAPI route: `POST /infer` accepts JSON `{ operation, prompt, negativePrompt?, image?, imageMime?, mask?, width, height, steps?, seed? }` and returns `{ "images": [{ "base64": "...", "mime": "image/png" }] }`.

### Option B — Hugging Face ZeroGPU Gradio Space

Free GPU access via `inference/zerogpu_app.py` (Gradio SDK 5, `@spaces.GPU`).

1. Create a **new Space** on Hugging Face: SDK **Gradio**, hardware **ZeroGPU** (free personal accounts in good standing can host up to 2 ZeroGPU Spaces with a verified email and an account older than 30 days).
2. Upload the `inference/` directory as the Space root (`app.py` entrypoint pointing to `zerogpu_app:demo`, plus `requirements.txt`, `contract.py`, `engine.py`, `cv_engine.py`).
3. Add `HF_SPACE_URL=https://<your-username>-<space-name>.hf.space` to Vercel. For a private Space (or higher quota), also set `HF_TOKEN` (reads from the token owner's daily quota).
4. Wait for the Space build to finish and confirm the Gradio `/call/infer` API works.

PIXELSGEN posts the same JSON body to `${HF_SPACE_URL}/call/infer` and parses Gradio's `{"data": [...]}` response (base64 PNG strings or objects).

**ZeroGPU free-tier reality:**
- Daily GPU quota: **2 minutes/day for unauthenticated visitors**, **5 minutes/day for free HF accounts**, 40 minutes for PRO. Quota resets 24 h after first usage.
- `@spaces.GPU` default maximum runtime is 60 s per call; longer operations need an explicit `duration` and consume more quota, with queue waits.
- ZeroGPU Spaces only support Gradio SDK; cold starts and queues are normal. Heavy SDXL or multi-model runs can exhaust the daily quota quickly.

### Option C — OpenAI Images (paid, opt-in)

Set `OPENAI_API_KEY` (and optionally `OPENAI_IMAGE_MODEL`). This incurs OpenAI usage charges and is **not** part of the ₹0 setup. Errors from upstream are sanitised before being shown to users.

---

## Model manifest and licences

Model weights are **not committed** to the repository (`checkpoints/` is git-ignored). Download them yourself from the upstream sources and accept their licences before use.

| Model ID | Operation(s) | Upstream source (pinned revision / SHA-256) | Licence |
| --- | --- | --- | --- |
| `sdxl-base-1.0` | `text-to-image`, `image-to-image` | `stabilityai/stable-diffusion-xl-base-1.0` @ `462165984030d82259a11f4367a4eed129e94a7b` | CreativeML OpenRAIL++ |
| `qwen-image-edit` | `image-to-image`, `inpaint` | `Qwen/Qwen-Image-Edit` @ `ac7f9318f633fc4b5778c59367c8128225f1e3de` | Apache-2.0 |
| `birefnet` | `background-remove` | `ZhengPeng7/BiRefNet` @ `ee8863f3d5a45cee9a24359528309b5b8b8ced06` | MIT (`trust_remote_code`) |
| `realesrgan-x4plus` | `upscale`, `restore` | `xinntao/Real-ESRGAN` v0.1.0 `RealESRGAN_x4plus.pth` @ `4fa0d38905f75ac06eb49a7951b426670021be3018265fd191d2125df9d682f1` | BSD-3-Clause source (verify weight terms before commercial redistribution) |
| `openai-gpt-image` | `text-to-image`, `image-to-image`, `inpaint` | OpenAI Images API | Proprietary / OpenAI API Terms (paid opt-in) |

GFPGAN v1.4, FLUX.1-schnell, SD 1.5 inpainting, ControlNet and ai-forever/Real-ESRGAN were evaluated and rejected; see `inference/LICENSES.md` and `inference/model_manifest.json` for exact reasons. The Open RAIL licence includes use restrictions; review them before deploying publicly. See `src/lib/models.ts` for the live registry and `GET /api/models` for runtime availability.

---

## Authentication and security

- Email + password sign-up/sign-in (`POST /api/auth/register`, `/api/auth/signin`, `/api/auth/signout`, `GET /api/auth/me`).
- Passwords hashed with Node `scrypt` + per-user random salt; verification is timing-safe.
- Session token stored in `pixelsgen_session` cookie: `HttpOnly`, `SameSite=Lax`, `Secure` in production, 30-day expiry; only the SHA-256 hash is persisted in the DB, and tokens are HMAC-SHA256 signed with `AUTH_SECRET`.
- All generation, job, and gallery routes require authentication and check `userId` ownership (another user's resource returns 404).
- CSRF protection via `requireSameOrigin()` on mutating calls; rate limits on auth and generation endpoints.
- Upload validation via magic-byte signatures (PNG / JPEG / WebP), ≤ 8192 px per side, ≤ 40 MP, ≤ 10 MB; upstream errors sanitised before display.
- Security headers in `next.config.ts`: `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`, CSP, and HSTS in production.

---

## Testing and checks

```powershell
npm ci
npm run typecheck
npm run lint
npm run test
npm run build
python -m unittest inference.test_inference_contract -v
```

With a local server running (`npm run start`), smoke-test endpoints with `npm run test:smoke` (cross-platform Node; `BASE_URL` overrides `http://localhost:3000`). Python checks: `python -m unittest discover -s inference -p 'test_*.py' -v` and `python -m unittest discover -s tests -p 'test_*.py' -v`.

CI runs the same checks on every push and pull request via `.github/workflows/ci.yml`.

---

## Deploying (GitHub + Vercel)

See **[DEPLOYMENT.md](DEPLOYMENT.md)** for the full step-by-step guide, including preview-first deployment, `npx vercel env add`, Blob/Neon setup, ZeroGPU Space creation, and DB migration commands.

Short version:

1. Push to GitHub `main`.
2. `npx vercel login` (browser login), `npx vercel link`, then `npx vercel` for a preview and `npx vercel --prod` to promote.
3. Set `AUTH_SECRET`, `BLOB_READ_WRITE_TOKEN`, `DATABASE_URL` (optional), and `HF_SPACE_URL` / `INFERENCE_URL` in Vercel project env vars.

`vercel.json` pins `framework: nextjs`, region `iad1`, and `maxDuration: 300` for API routes (verified as the Hobby default/maximum with Fluid compute). See DEPLOYMENT.md for the `after()` timeout caveat on serverless functions.

---

## Free-tier limits (₹0 budget)

| Resource | Free allowance | Notes |
| --- | --- | --- |
| Vercel Hobby | 100 GB bandwidth/mo, 300 s function duration | No paid add-ons; avoid paid integrations and team seats |
| Vercel Blob | 1 GB storage | Each 1024×1024 PNG is ~1–3 MB; delete old creations or use cleanup |
| Neon Free Postgres | 100 compute-hours/mo, 1 GB storage, 5 GB egress | Scales to zero when idle |
| HF ZeroGPU | 2 min/day anonymous, 5 min/day free account | Shared GPU queues; quota applies per visitor or token owner |
| GitHub Actions | 2,000 min/mo (public repos) | CI uses standard runners only |

No paid resources are created by this project. Only `OPENAI_API_KEY` introduces charges, and only if you explicitly configure it.

---

## Known limitations

- Generation quality and speed are bounded by the free GPU worker; ZeroGPU queues and daily quotas can block generation.
- Local `storage/` is for development only; Vercel needs `BLOB_READ_WRITE_TOKEN` for persistence.
- In-memory rate limiting is per function instance and does not provide a hard global cap across serverless invocations.
- Logo SVG export is not implemented (raster PNG only); image models do not reliably render legible text in posters.
- The `json-blob` repository mode stores each user, email index, session, job and creation as its own JSON blob under `db/<VERCEL_ENV>/`; creates are atomic (`allowOverwrite: false`), preventing lost updates. `listCreations` uses Vercel Blob `list`, so high-traffic deployments should switch to `DATABASE_URL` (Postgres) to stay well within the Blob free-tier advanced-operation quota.
