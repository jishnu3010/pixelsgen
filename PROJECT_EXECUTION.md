# PIXELSGEN — Project Execution Checklist

Central tracking board for the PIXELSGEN build. **All items remain `Pending verification` until checked by Agent 8 (QA) and/or Agent 0 (lead).** Do not mark a row `Done` based on an author's self-report alone; record the exact command and observed result.

- **Root:** `C:\Users\jishn\Downloads\build-pixelforge-ai-platform`
- **Remote:** `https://github.com/jishnu3010/pixelsgen.git`
- **Budget:** ₹0 — no paid API keys, paid cloud resources, or plan upgrades.
- **Shared contracts:** [`CONTRACTS.md`](CONTRACTS.md) (authoritative for all signatures).

---

## Agent ownership

| Agent | Scope / exclusive files |
| --- | --- |
| Agent 0 | Lead, shared contracts, Phase orchestration, Vercel browser login & final deployment |
| Agent 1 | Frontend: `src/app/**` (pages/UI), `src/components/**`, `src/hooks/**`, `src/services/**`, `public/samples/**`, `scripts/generate-samples.py` |
| Agent 2 | `src/lib/providers.ts`, `src/lib/creations.ts`, `src/lib/pipelines.ts`, `src/app/api/**` |
| Agent 3 | `src/lib/models.ts`, `inference/contract.py`, `inference/engine.py`, `inference/manifest.py`, `inference/zerogpu_app.py`, `inference/requirements.txt` |
| Agent 4 | `inference/api_app.py`, `inference/cv_engine.py`, `inference/test_inference_contract.py` |
| Agent 5 | `src/lib/storage.ts`, `src/db/repository.ts`, `src/db/schema.ts`, `src/db/index.ts`, `drizzle.config.json` / `drizzle.config.ts` |
| Agent 6 | `src/lib/auth.ts`, `src/lib/security.ts`, `src/lib/rate-limit.ts`, `src/app/api/auth/**` |
| Agent 7 (this agent) | `next.config.ts`, `vercel.json`, `.env.example`, `.gitignore`, `README.md`, `DEPLOYMENT.md`, `PROJECT_EXECUTION.md`, `.github/workflows/ci.yml`, `scripts/deploy-check.ps1`, `drizzle.config.ts` *only if Agent 5 requests deleting `drizzle.config.json`* |
| Agent 8 | `tests/**`, `scripts/verify-*.py`, QA reports (never report unexecuted tests as passed) |

---

## Phase 0 — Contracts and bootstrap

| # | Deliverable | Owner | Status | Verification |
| --- | --- | --- | --- | --- |
| 0.1 | `CONTRACTS.md` with storage, repo, auth, security, inference, job, frontend, package, QA contracts | Agent 0 | Pending verification | Read + sign-off by Agent 0 |
| 0.2 | PIXELSGEN branding throughout (no PixelForge references) | All agents | Pending verification | `grep -ri pixelforge` (excluding git history) |
| 0.3 | GitHub remote configured and authenticated | Agent 0 | Pending verification | `git remote -v` |
| 0.4 | ₹0 constraint respected (no paid resources) | Agent 0 / Agent 7 | Pending verification | Env & Vercel dashboard audit |

## Phase 1 — Package and build configuration

| # | Deliverable | Owner | Status | Verification |
| --- | --- | --- | --- | --- |
| 1.1 | `package.json` deps (`@vercel/blob`, `tsx` dev, `vercel` via npx) and scripts (`dev`, `build`, `start`, `lint`, `typecheck`, `test`, `test:smoke`) | Agent 7 / Agent 0 | Pending verification | `npm ci` + `npm run typecheck` |
| 1.2 | `package-lock.json` generated and committed (required by `npm ci` in CI) | Agent 7 / Agent 0 | **Blocked / pending** | `Test-Path package-lock.json` |
| 1.3 | `next.config.ts` security headers (CSP, nosniff, Referrer-Policy, X-Frame-Options, Permissions-Policy, prod HSTS) | Agent 7 | Pending verification | `npm run build` + header check on running server |
| 1.4 | `vercel.json` (`framework: nextjs`, `iad1`, `maxDuration: 300` API routes) | Agent 7 | Pending verification | `npx vercel --help` / preview deploy inspection |
| 1.5 | `.env.example` documents all variables without secrets; `.gitignore` excludes secrets, outputs, caches | Agent 7 | Pending verification | `git check-ignore`, secret scan |

## Phase 2 — Storage and repository

| # | Deliverable | Owner | Status | Verification |
| --- | --- | --- | --- | --- |
| 2.1 | `src/lib/storage.ts` (`local` / `blob`, key sanitisation) per Contract §1 | Agent 5 | Pending verification | Agent 8 tests |
| 2.2 | `src/db/repository.ts` (`postgres` / `json-blob`, mutex, lazy pool) per Contract §2 | Agent 5 | Pending verification | Agent 8 tests |
| 2.3 | `src/db/schema.ts` updated (users, sessions, jobs, creations) | Agent 5 | Pending verification | `npx drizzle-kit generate` / typecheck |
| 2.4 | Drizzle config (`drizzle.config.json` or requested `drizzle.config.ts`) | Agent 5 | Pending verification | `npx drizzle-kit push --dry-run` |

## Phase 3 — Authentication, security and rate limiting

| # | Deliverable | Owner | Status | Verification |
| --- | --- | --- | --- | --- |
| 3.1 | `src/lib/auth.ts` (scrypt, HMAC sessions, HttpOnly cookie, `requireSameOrigin`) per Contract §3 | Agent 6 | Pending verification | Agent 8 tests |
| 3.2 | `src/lib/security.ts` (magic-byte validation, error sanitisation) per Contract §4 | Agent 6 | Pending verification | Agent 8 tests |
| 3.3 | `src/lib/rate-limit.ts` per Contract §4 | Agent 6 | Pending verification | Agent 8 tests |
| 3.4 | `src/app/api/auth/*` (register, signin, signout, me) | Agent 6 | Pending verification | `npm run test:smoke` / Agent 8 |

## Phase 4 — Inference adapters, jobs and API routes

| # | Deliverable | Owner | Status | Verification |
| --- | --- | --- | --- | --- |
| 4.1 | `src/lib/providers.ts` (`openai-images`, `http-worker`, `hf-zerogpu`) per Contract §5 | Agent 2 | Pending verification | Agent 8 tests |
| 4.2 | `src/lib/creations.ts` (`startPlan`, `after()`, timeout, `serializeCreation`) per Contract §6 | Agent 2 | Pending verification | Agent 8 tests |
| 4.3 | `src/lib/pipelines.ts` and all `src/app/api/**` routes with auth + ownership | Agent 2 | Pending verification | `npm run test:smoke` / Agent 8 |
| 4.4 | Honest 503 when no provider configured (no fabricated images) | Agent 2 | Pending verification | Agent 8 |

## Phase 5 — Model manifest and ZeroGPU Gradio Space

| # | Deliverable | Owner | Status | Verification |
| --- | --- | --- | --- | --- |
| 5.1 | `src/lib/models.ts` manifest with `ModelAdapter` union from Contract §5 and licences | Agent 3 | Pending verification | `GET /api/models` + Agent 8 |
| 5.2 | `inference/contract.py` (`infer(...)` signature) | Agent 3 | Pending verification | `inference.test_inference_contract` |
| 5.3 | `inference/engine.py`, `inference/manifest.py`, `inference/requirements.txt` | Agent 3 | Pending verification | Python tests + local import |
| 5.4 | `inference/zerogpu_app.py` (Gradio `@spaces.GPU`, `/call/infer`) | Agent 3 | Pending verification | HF Space preview |

## Phase 6 — FastAPI worker and CV engine

| # | Deliverable | Owner | Status | Verification |
| --- | --- | --- | --- | --- |
| 6.1 | `inference/api_app.py` (FastAPI `/infer`, `/health`) | Agent 4 | Pending verification | `python -m unittest inference.test_inference_contract -v` |
| 6.2 | `inference/cv_engine.py` (Pillow/NumPy CV operations) | Agent 4 | Pending verification | Python tests |
| 6.3 | `inference/test_inference_contract.py` | Agent 4 | Pending verification | CI Python job |

## Phase 7 — Frontend and showcase assets

| # | Deliverable | Owner | Status | Verification |
| --- | --- | --- | --- | --- |
| 7.1 | Landing, studio routes, components, auth UI (`/signin`, navbar menu, studio guard) per Contract §7 | Agent 1 | Pending verification | `npm run build` + manual flow |
| 7.2 | `useJob` bounded polling (~180 s) surfaces `job.error` | Agent 1 | Pending verification | Agent 8 |
| 7.3 | Tools reflect real `/api/models` availability | Agent 1 | Pending verification | Agent 8 |
| 7.4 | `public/samples/*.jpg` for all 8 paths in `src/lib/samples.ts` | Agent 1 | Pending verification | File check + image load |

## Phase 8 — Deployment, CI and documentation

| # | Deliverable | Owner | Status | Verification |
| --- | --- | --- | --- | --- |
| 8.1 | `.github/workflows/ci.yml` (`npm ci`, typecheck, lint, test, build, Python contract test) | Agent 7 | Pending verification | GitHub Actions green run |
| 8.2 | `README.md` (architecture, features, setup, workers, licences, storage/DB, auth, security, ₹0 limits) | Agent 7 | Pending verification | Doc review by Agent 0 |
| 8.3 | `DEPLOYMENT.md` (GitHub + Vercel, `vercel env add`, preview-first, ZeroGPU Space, migrations) | Agent 7 | Pending verification | Doc review by Agent 0 |
| 8.4 | `PROJECT_EXECUTION.md` (this checklist) | Agent 7 | Pending verification | Agent 0 |
| 8.5 | `scripts/deploy-check.ps1` (optional helper) | Agent 7 | Pending verification | Local run |

## Phase 9 — QA and verification

| # | Deliverable | Owner | Status | Verification |
| --- | --- | --- | --- | --- |
| 9.1 | `tests/*.test.ts` and `scripts/verify-*.py` | Agent 8 | Pending verification | `npm run test` + Python verify scripts |
| 9.2 | Full local check suite: typecheck, lint, tests, build, Python contract test | Agent 8 | Pending verification | Exact commands + results logged |
| 9.3 | Security header verification (CSP, HSTS in prod, nosniff, frame deny) | Agent 8 | Pending verification | `curl -I` against running server |
| 9.4 | Cross-user isolation / auth / upload validation checks | Agent 8 | Pending verification | Agent 8 report |

## Phase 10 — Deployment (preview → production)

| # | Deliverable | Owner | Status | Verification |
| --- | --- | --- | --- | --- |
| 10.1 | Vercel CLI browser login (`npx vercel login`) | Agent 0 | **Blocked / pending** | `npx vercel whoami` |
| 10.2 | Create/link Vercel project `pixelsgen`; free Blob + optional Neon | Agent 0 + Agent 7 | Pending verification | Dashboard + `npx vercel env ls` |
| 10.3 | Configure env vars (`AUTH_SECRET`, `BLOB_READ_WRITE_TOKEN`, optional `DATABASE_URL`, `HF_SPACE_URL` / `INFERENCE_URL`) | Agent 0 | Pending verification | `GET /api/health`, `GET /api/models` |
| 10.4 | Deploy preview via `npx vercel` and smoke-test | Agent 0 + Agent 8 | Pending verification | Preview URL + smoke results |
| 10.5 | Promote to production via `npx vercel --prod` | Agent 0 | Pending verification | Production URL + smoke results |
| 10.6 | Push `main` to GitHub; verify Actions CI | Agent 0 | Pending verification | GitHub Actions run |

## Phase 11 — Final audit and sign-off

| # | Deliverable | Owner | Status | Verification |
| --- | --- | --- | --- | --- |
| 11.1 | No unexecuted test reported as passed; all evidence logged | Agent 8 | Pending verification | QA report |
| 11.2 | Zero paid resources / zero unexpected spend | Agent 0 | Pending verification | Billing dashboards |
| 11.3 | Documentation matches deployed behaviour | Agent 0 + Agent 7 | Pending verification | Final review |

---

## Current blockers / open items

1. **`package-lock.json` not yet present** — `npm ci` in CI and Vercel requires it. Generate with `npm install` and commit.
2. **Vercel CLI unauthenticated** — Agent 0 performs the interactive browser login (`npx vercel login`).
3. **ZeroGPU Space not created** — requires Agent 0/user HF account (verified email, >30 days) and upload of `inference/`.
4. **Drizzle config naming** — `drizzle.config.json` currently exists; switch to `drizzle.config.ts` only if Agent 5 explicitly requests removal of the JSON file.
5. **Runtime verification pending** — Agent 8 / Agent 0 will confirm all `Pending verification` rows with exact commands and results.
