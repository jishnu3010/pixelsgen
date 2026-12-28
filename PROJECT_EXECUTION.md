# PIXELSGEN — Project Execution Checklist

Central tracking board for the PIXELSGEN build. Statuses below record **commands actually executed and their observed results** (lead integration on 2026-12-28). No row is marked verified from an author's self-report alone.

- **Root:** `C:\Users\jishn\Downloads\build-pixelforge-ai-platform`
- **Remote:** `https://github.com/jishnu3010/pixelsgen.git` (commit `e0469a7` pushed to `main`)
- **Budget:** ₹0 — no paid API keys, paid cloud resources, or plan upgrades.
- **Shared contracts:** [`CONTRACTS.md`](CONTRACTS.md) (authoritative for all signatures).

---

## Agent ownership (as planned)

| Agent | Scope / exclusive files |
| --- | --- |
| Agent 0 | Lead, shared contracts, Phase orchestration, Vercel browser login & final deployment |
| Agent 1 | Frontend: `src/app/**` (pages/UI), `src/components/**`, `src/hooks/**`, `src/services/**`, `public/samples/**`, `scripts/generate-samples.py` |
| Agent 2 | `src/lib/providers.ts`, `src/lib/creations.ts`, `src/lib/pipelines.ts`, `src/app/api/**` |
| Agent 3 | `src/lib/models.ts`, `inference/contract.py`, `inference/engine.py`, `inference/model_manifest.json`, `inference/zerogpu_app.py`, `inference/requirements.txt` |
| Agent 4 | `inference/api_app.py`, `inference/cv_engine.py`, `inference/test_inference_contract.py` |
| Agent 5 | `src/lib/storage.ts`, `src/db/repository.ts`, `src/db/schema.ts`, `src/db/index.ts`, `drizzle.config.ts` |
| Agent 6 | `src/lib/auth.ts`, `src/lib/security.ts`, `src/lib/rate-limit.ts`, `src/app/api/auth/**` |
| Agent 7 | `next.config.ts`, `vercel.json`, `.env.example`, `.gitignore`, `README.md`, `DEPLOYMENT.md`, `PROJECT_EXECUTION.md`, `.github/workflows/ci.yml`, `scripts/deploy-check.ps1` |
| Agent 8 | `tests/**`, `scripts/verify-*.py`, QA reports (never report unexecuted tests as passed) |

> All 8 specialist subagents hit the OpenCode `Free usage limit reached` cap; Phases 1–9 were integrated directly in the lead session.

---

## Phase 0 — Contracts and bootstrap

| # | Deliverable | Status | Verification |
| --- | --- | --- | --- |
| 0.1 | `CONTRACTS.md` with storage, repo, auth, security, inference, job, frontend, package, QA contracts | Verified | File read + aligned TS/Python signatures |
| 0.2 | PIXELSGEN branding throughout (no PixelForge references in source) | Verified | `grep` over `*.{ts,tsx,json,md,py,yml,example,mjs,sh}` returns only descriptive mentions in `CONTRACTS.md`/`PROJECT_EXECUTION.md` |
| 0.3 | GitHub remote configured and authenticated | Verified | `git ls-remote origin refs/heads/main` → `e0469a7076f585b91549dcf17a2d72292bef401d` |
| 0.4 | ₹0 constraint respected | Verified locally | No paid env vars set; no paid resources created; Vercel billing not yet accessed (pending login) |

## Phase 1 — Package and build configuration

| # | Deliverable | Status | Verification |
| --- | --- | --- | --- |
| 1.1 | `package.json` deps (`@vercel/blob`, `tsx`, `server-only` dev) and scripts (`dev`, `build`, `start`, `lint`, `typecheck`, `test`, `test:smoke`) | Verified | `npm install` (403 packages); `npm run typecheck` clean |
| 1.2 | `package-lock.json` generated and committed | Verified | Staged in commit `e0469a7` |
| 1.3 | `next.config.ts` security headers (CSP, nosniff, Referrer-Policy, X-Frame-Options, Permissions-Policy, prod HSTS) | Verified | `npm run build` succeeded; config inspected |
| 1.4 | `vercel.json` (`framework: nextjs`, `iad1`, `maxDuration: 300` API routes) | Pending deploy | Committed; Vercel interpretation unverified until login |
| 1.5 | `.env.example` documents all variables without secrets; `.gitignore` excludes secrets, outputs, caches, `*.pth` | Verified | `git add -A --dry-run` found only `.env.example` among env-matching paths |

## Phase 2 — Storage and repository

| # | Deliverable | Status | Verification |
| --- | --- | --- | --- |
| 2.1 | `src/lib/storage.ts` (`local` / `blob`, `sanitizeKey`, `head`+fetch, `createObject`, `listKeys`, `isBlobNotFound`) | Verified | `npm test` → `storage.ts: local driver put/get/delete and key sanitization` PASS; live Blob `head`/`put`/`del` PASS; `npm run typecheck` clean |
| 2.2 | `src/db/repository.ts` (`postgres` / entity-scoped `json-blob`, lazy pg pool) | Verified (json-blob) | `npm test` → `repository.ts` CRUD, isolation, duplicate-email rejection, 6 concurrent writes PASS; production concurrent signup → `[201, 409, 409, 409]` + auth/me 200; postgres path untested (no `DATABASE_URL`) |
| 2.3 | `src/db/schema.ts` updated (users, sessions, jobs, creations) | Verified (types) | `npm run typecheck` clean; SQL migrations in `src/db/migrations/` |
| 2.4 | Drizzle config `drizzle.config.ts` | Verified (file) | Present; `drizzle-kit push` not run (no database provisioned) |

## Phase 3 — Authentication, security and rate limiting

| # | Deliverable | Status | Verification |
| --- | --- | --- | --- |
| 3.1 | `src/lib/auth.ts` (scrypt, HMAC sessions, HttpOnly cookie, `requireSameOrigin`) | Verified | `npm test` → `auth.ts` PASS; smoke register/me/signout PASS |
| 3.2 | `src/lib/security.ts` (magic-byte validation, error sanitisation) | Verified | `npm test` → 3 `security.ts` tests PASS |
| 3.3 | `src/lib/rate-limit.ts` | Verified (build) | `npm run typecheck` + `npm run build` clean; in-memory only |
| 3.4 | `src/app/api/auth/*` (register, signin, signout, me) | Verified | `node tests/smoke.mjs` → register 201, auth/me 200 + email, signout 200, post-signout gallery 401 |

## Phase 4 — Inference adapters, jobs and API routes

| # | Deliverable | Status | Verification |
| --- | --- | --- | --- |
| 4.1 | `src/lib/providers.ts` (`openai-images`, `http-worker`, `hf-zerogpu`) | Verified (code) | `npm run typecheck` clean; adapters gated on real env, no live provider configured |
| 4.2 | `src/lib/creations.ts` (`startPlan`, `after()`, timeout, `serializeCreation`) | Verified (code) | `npm run build` clean; no live generation without provider |
| 4.3 | `src/lib/pipelines.ts` and all `src/app/api/**` routes with auth + ownership | Verified | `npm test` → `tests/api.integration.test.ts` PASS; `node tests/smoke.mjs` 35/35 PASS |
| 4.4 | Honest 503 when no provider configured (no fabricated images) | Verified | `node tests/smoke.mjs` → `generate without provider -> 503 (503)`; `npm test` → `models.ts` PASS |

## Phase 5 — Model manifest and ZeroGPU Gradio Space

| # | Deliverable | Status | Verification |
| --- | --- | --- | --- |
| 5.1 | `src/lib/models.ts` manifest with `ModelAdapter` union and licences | Verified | `GET /api/models` 200 + list PASS; `npm test` → `models.ts` PASS |
| 5.2 | `inference/contract.py` (`infer(...)` signature) | Verified | 15 Python tests PASS |
| 5.3 | `inference/engine.py`, `inference/model_manifest.json`, `inference/download_models.py`, `inference/requirements.txt`, `inference/LICENSES.md` | Verified | `python -m py_compile` all files OK; pinned SHAs verified against HF/GitHub APIs; Real-ESRGAN CPU inference verified (64×64 → 256×256, std=88.50) |
| 5.4 | `inference/zerogpu_app.py` (Gradio `@spaces.GPU`, `/call/infer`) | Verified (syntax) | `python -m py_compile` OK; HF Space not yet created (needs user HF account) |

## Phase 6 — FastAPI worker and CV engine

| # | Deliverable | Status | Verification |
| --- | --- | --- | --- |
| 6.1 | `inference/api_app.py` (FastAPI `/infer`, `/health`) | Verified | `python -m unittest discover -s inference -p 'test_*.py' -v` → 15 tests OK |
| 6.2 | `inference/cv_engine.py` (Pillow/NumPy CV operations) | Verified | Same 15 tests OK |
| 6.3 | `inference/test_inference_contract.py` | Verified | `Ran 15 tests ... OK` |

## Phase 7 — Frontend and showcase assets

| # | Deliverable | Status | Verification |
| --- | --- | --- | --- |
| 7.1 | Landing, studio routes, components, auth UI | Verified (build/routes) | `node tests/smoke.mjs` → 15 pages 200, `/studio/nope` 404; `npm run build` clean |
| 7.2 | `useJob` bounded polling (~180 s) surfaces `job.error` | Verified (code) | Source inspected; no live job executed (no provider) |
| 7.3 | Tools reflect real `/api/models` availability | Verified (code) | Registry-driven; `/api/models` smoke PASS |
| 7.4 | `public/samples/*.jpg` for all 8 paths in `src/lib/samples.ts` | Verified | 8 files committed; `/samples/ghibli-landscape.jpg` 200 PASS |

## Phase 8 — Deployment, CI and documentation

| # | Deliverable | Status | Verification |
| --- | --- | --- | --- |
| 8.1 | `.github/workflows/ci.yml` (`npm ci`, typecheck, lint, test, build, Python contract + harness tests) | Verified (remote) | GitHub Actions run #2 (`c67bc05`): both `Node / Next.js` and `Python inference contract` jobs `conclusion: success`; run #1 (`e0469a7`) also `success` |
| 8.2 | `README.md` reconciled with actual models/limits/paths | Verified | Doc review against `src/lib/models.ts` and `inference/model_manifest.json` |
| 8.3 | `DEPLOYMENT.md` (GitHub + Vercel, env vars, preview-first, ZeroGPU Space, migrations) | Verified | Doc review; stale `drizzle.config.json` / health-mode notes corrected |
| 8.4 | `PROJECT_EXECUTION.md` (this checklist) | Verified | Updated from observed results |
| 8.5 | `scripts/deploy-check.ps1` | Verified (file) | Committed; not executed end-to-end |

## Phase 9 — QA and verification

| # | Deliverable | Status | Verification |
| --- | --- | --- | --- |
| 9.1 | `tests/*.test.ts`, `tests/smoke.mjs`, `scripts/verify-*.py` | Verified | `npm test`: 10/10 pass; `node tests/smoke.mjs`: 35/35 PASS; `python -m unittest discover -s tests -p 'test_*.py' -v`: 3/3 OK |
| 9.2 | Full local check suite | Verified | `npm run typecheck` clean; `npm run lint` 0 errors (9 `<img>` warnings); `npm test` 10/10; `npm run build` succeeded; `python -m unittest discover -s inference -p 'test_*.py' -v` 15/15 OK; `node tests/smoke.mjs` 35/35 PASS |
| 9.3 | Security header verification | Verified (config) | `next.config.ts` inspected; live HTTP header check pending deployed URL |
| 9.4 | Cross-user isolation / auth / upload validation checks | Verified (local) | `tests/api.integration.test.ts` PASS |

## Phase 10 — Deployment (preview → production)

| # | Deliverable | Status | Verification |
| --- | --- | --- | --- |
| 10.1 | Vercel CLI browser login (`npx vercel login`) | Verified | `npx --yes vercel@latest whoami` → `jishnurachamalla-3203`; team `jishnurachamalla-gmailcoms-projects` (`hobby`) |
| 10.2 | Create/link Vercel project `pixelsgen`; free Blob + optional Neon | Verified | `jishnurachamalla-gmailcoms-projects/pixelsgen` (`prj_C6Fxanpd3WXx3KZBqtjSfXprbJ49`); Git `jishnu3010/pixelsgen (GitHub)` connected; free public Blob `pixelsgen-blob` (`store_g6oWtIfZpc9pKmte`, iad1) connected with static token; Neon not needed (`json-blob` mode) |
| 10.3 | Configure env vars (`AUTH_SECRET`, `BLOB_READ_WRITE_TOKEN`, optional `DATABASE_URL`, `HF_SPACE_URL` / `INFERENCE_URL`) | Verified | `AUTH_SECRET` (Hidden Secret, Production/Preview/Development), `BLOB_READ_WRITE_TOKEN` (all environments), `BLOB_STORE_ID`, `BLOB_WEBHOOK_PUBLIC_KEY`; no paid/unnecessary keys |
| 10.4 | Deploy preview and smoke-test | Verified | Vercel forced the new project's first deployment to be Production (user approved); afterwards entity-scoped repo fixed concurrent lost updates and Preview `https://pixelsgen-4oj56g6k2-jishnurachamalla-gmailcoms-projects.vercel.app` → `node tests/smoke.mjs` 35/35 ALL CHECKS PASSED |
| 10.5 | Deploy production and verify live journeys | Verified | `https://pixelsgen.vercel.app` (final deployment `dpl_22BUAEq1jZ1jhp6qoSA54BU1i3Zx`); `/api/health` → `{"ok":true,"storage":"blob","repository":"json-blob","authSecret":true,"inferenceProvider":false}`; smoke 35/35 ALL CHECKS PASSED; concurrent signup `[201, 409, 409, 409]`; CSP/HSTS/X-Frame-Options/nosniff verified |
| 10.6 | Push `main` to GitHub; verify Actions CI | Verified | `git ls-remote origin refs/heads/main` → `b620238`; GitHub Actions runs #1–#5 all `success` (final run #5 `52228519256`: both jobs green); Git auto-deploys for `main` and `preview` both Ready |

## Phase 11 — Final audit and sign-off

| # | Deliverable | Status | Verification |
| --- | --- | --- | --- |
| 11.1 | No unexecuted test reported as passed; all evidence logged | Verified | Exact local + GitHub Actions + live Preview/Production results recorded above |
| 11.2 | Zero paid resources / zero unexpected spend | Verified (resource inventory) | Only Hobby Vercel project, free public Blob store, free GitHub Actions; no paid APIs, GPU machines, Neon/Prisma paid tiers or upgrades created; Vercel/HF billing dashboards still require owner browser inspection |
| 11.3 | Documentation matches deployed behaviour | Verified | `README.md`, `DEPLOYMENT.md`, `CONTRACTS.md`, `PROJECT_EXECUTION.md` reconciled with entity-scoped `json-blob` storage and live `/api/health` output |

---

## Current blockers / manual actions

1. **Live GPU inference (user account action):** no ZeroGPU Space or FastAPI worker is provisioned yet, so every generation request on the live site honestly returns HTTP 503. To enable ₹0 GPU generation, create a free Hugging Face Gradio ZeroGPU Space (`inference/` + `app.py` per `DEPLOYMENT.md`), then set `HF_SPACE_URL` on Vercel (Production + Preview). Free quota: 2 min/day anonymous, 5 min/day free HF account; SDXL (10.28 GB) and Qwen Image Edit (40.86 GB) must fit the 50 GB Space disk.
2. **Vercel 2FA recommendation:** Vercel CLI advised enabling 2FA in a browser at `https://vercel.com/account/settings/authentication?setup=authenticator` (account owner action; optional).
3. **Optional Neon Free Postgres:** only needed for richer queries or high-volume traffic under the Blob 2k advanced-ops/month quota; set `DATABASE_URL` and run `npx drizzle-kit push` or apply `src/db/migrations/*.sql`.
4. **Automated Git deploys:** `main` is the Vercel Production branch and `preview` builds Previews; pushes to `main` trigger CI + auto-deploy.
