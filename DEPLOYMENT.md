# PIXELSGEN — Deployment Guide (₹0 / Free Tier)

This guide takes a fresh checkout to a public GitHub repo, a Vercel Hobby deployment, optional free Neon Postgres and Vercel Blob, and a free Hugging Face ZeroGPU inference Space. **Do not upgrade any plan or create paid resources.**

---

## 0. Prerequisites

- Node.js 20+ (24 recommended) and npm
- Git + GitHub account (`https://github.com/jishnu3010/pixelsgen.git` is already configured as `origin` in this workspace)
- Vercel account (Hobby / Free)
- Hugging Face account with a verified email, older than 30 days (required to host a free ZeroGPU Space)
- Optional: Neon account (Free plan) and local Docker/Postgres if testing migrations locally

Generate the required auth secret first:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Save this value somewhere safe — you will paste it into Vercel env vars and `.env.local`.

---

## 1. Verify the repository before pushing

From the project root:

```powershell
npm ci
npm run typecheck
npm run lint
npm run test
npm run build
python -m unittest inference.test_inference_contract -v
```

> `npm ci` requires `package-lock.json` to be committed. If it is missing, run `npm install` once and commit the generated lock file.

Check that no secrets are staged:

```powershell
git status --short
git check-ignore -v .env .env.local storage/ checkpoints/ .vercel/
```

Then push:

```powershell
git add -A
git commit -m "PIXELSGEN: initial platform"
git branch -M main
git push -u origin main
```

`.github/workflows/ci.yml` runs the checks above on every push and pull request.

---

## 2. Connect Vercel (browser login)

Vercel CLI authentication is interactive; run it in a terminal you control:

```powershell
npx vercel login
```

Complete the browser login, then link the repo to a Vercel project:

```powershell
npx vercel link
```

Choose **Link to existing project?** → **No**, set project name `pixelsgen`, and confirm the root directory (`.`). This creates `.vercel/` locally (git-ignored).

> Alternatively, import the GitHub repo at `https://vercel.com/new` using the GitHub integration. For preview-first releases, **disable automatic production deployments on `main`** in Project Settings → Git, or use the CLI workflow below.

---

## 3. Set environment variables with `npx vercel env add`

`AUTH_SECRET` is **required in production** — the app fails fast without it. Add variables for **Preview** and **Production** separately (or add to all environments when prompted):

```powershell
# Required
npx vercel env add AUTH_SECRET production
npx vercel env add AUTH_SECRET preview

# Recommended (free Vercel Blob, 1 GB)
npx vercel env add BLOB_READ_WRITE_TOKEN production
npx vercel env add BLOB_READ_WRITE_TOKEN preview

# Free Neon Postgres (optional — omit to use entity-scoped json-blob records in Blob)
npx vercel env add DATABASE_URL production
npx vercel env add DATABASE_URL preview

# Free inference (choose one or both)
npx vercel env add HF_SPACE_URL production
npx vercel env add HF_SPACE_URL preview
npx vercel env add HF_TOKEN production          # only if using a private Space / higher quota
npx vercel env add INFERENCE_URL production     # self-hosted FastAPI worker
npx vercel env add INFERENCE_API_KEY production # only if your worker requires a token

# Optional tuning
npx vercel env add INFERENCE_TIMEOUT_MS production
```

Each `env add` prompts for the value. Never echo real secrets in chat, logs, or commit messages. To inspect names only (not values):

```powershell
npx vercel env ls
```

To remove or change a variable: `npx vercel env rm <NAME> production` then re-add it, or edit it in Vercel Dashboard → Settings → Environment Variables. After changing env vars, redeploy so the functions pick up the new values.

### Free storage setup

**Vercel Blob (recommended, 1 GB free):**
1. Vercel Dashboard → **Storage** → **Create Database** → **Blob** (Free/Hobby).
2. Connect it to the `pixelsgen` project.
3. Copy the `BLOB_READ_WRITE_TOKEN` into the env vars above (Production and Preview).

**Neon Postgres (optional, 100 compute-hours/month free):**
1. Neon Console → **Create project** → Free plan, region closest to `iad1` (US East).
2. Copy the pooled connection string (`postgresql://...?sslmode=require`) into `DATABASE_URL`.
3. Apply the schema (see section 6).

If you skip `DATABASE_URL`, PIXELSGEN uses the `json-blob` repository (one JSON blob per entity under `db/<VERCEL_ENV>/` in Blob). If you also skip `BLOB_READ_WRITE_TOKEN`, local `storage/` is used — **this does not persist on Vercel**.

---

## 4. Preview-first deployment

Always validate a preview deployment before promoting to production:

```powershell
# Builds and deploys a preview URL (e.g. https://pixelsgen-abc123.vercel.app)
npx vercel
```

On the preview URL:
1. Open `/api/health` and confirm `{"ok":true}` (200).
2. Open `/api/models` and verify that your configured provider is listed as `available: true` with a real `reason`.
3. Register a test account at `/signin`, sign in, and generate one image (if a provider is configured).
4. Check the gallery, download, favourite, and sign-out flows.
5. Inspect `npx vercel logs <preview-url>` for errors.

Only after the preview passes, promote it:

```powershell
npx vercel --prod
```

Or promote a specific preview deployment from the dashboard (Deployments → `...` → **Promote to Production**).

`vercel.json` sets `framework: nextjs`, `regions: ["iad1"]`, and `maxDuration: 300` on `src/app/api/**/*.ts`. Vercel documents 300 s as the default and maximum for Hobby with Fluid compute (no upgrade needed). Note that Next.js `after()` background work shares the invoking function's duration limit, so slow multi-minute inference can be cut off at 300 s; keep worker timeouts conservative (`INFERENCE_TIMEOUT_MS` default 240000 ms) and expect occasional timeouts on queue-heavy free GPUs.

---

## 5. Create the HF ZeroGPU Gradio Space (₹0 GPU)

Requires a Hugging Face account with verified email and age > 30 days (free personal accounts can host 2 ZeroGPU Spaces).

1. Go to `https://huggingface.co/spaces` → **New Space**.
2. Name it e.g. `pixelsgen-worker`, choose **Gradio** SDK, visibility **Public** (or Private if you will set `HF_TOKEN`).
3. Create the Space (starts on free CPU Basic).
4. Push the repository's `inference/` directory into the Space repository (as `inference/`) and add an `app.py` at the Space root:
   ```python
   from inference.zerogpu_app import demo

   if __name__ == "__main__":
       demo.launch()
   ```
   Include `inference/model_manifest.json`, `inference/contract.py`, `inference/engine.py`, `inference/cv_engine.py`, `inference/zerogpu_app.py` and `inference/requirements.txt`. `zerogpu_app.py` exposes `demo` (Gradio `gr.Interface` with `@spaces.GPU` on `infer`) and the programmatic `/call/infer` API.
5. In Space **Settings → Hardware**, select **ZeroGPU** (free). Aim for `large` GPU size and short `@spaces.GPU(duration=...)` values to conserve quota.
6. Wait for the build to finish and check **Logs** for runtime errors. Test the Gradio `/call/infer` endpoint from the Space's "Use via API" panel.
7. Add `HF_SPACE_URL=https://<your-username>-pixelsgen-worker.hf.space` to Vercel (Production and Preview). Optionally add `HF_TOKEN` for a private Space.

**Quota reality (free):**
- 2 minutes/day of GPU time for unauthenticated visitors; 5 minutes/day for free HF accounts; 40 minutes for PRO.
- Includes queue wait times and build/run overhead; `@spaces.GPU` defaults to a 60 s maximum per call.
- Models download into the Space's disk on first run; large checkpoints can slow cold starts.

### Alternative: self-hosted FastAPI worker

On your own GPU machine:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r inference/requirements.txt
uvicorn inference.api_app:app --host 0.0.0.0 --port 8000
```

Expose it via a secure tunnel / reverse proxy with TLS, then set `INFERENCE_URL=https://<host>` and optionally `INFERENCE_API_KEY`. Do **not** expose an unprotected GPU endpoint publicly.

---

## 6. Database migrations (only when `DATABASE_URL` is set)

The `json-blob` mode needs **no migrations**. For Neon / Postgres:

1. Set `DATABASE_URL` in your shell (same value as Vercel):

   ```powershell
   $env:DATABASE_URL = "postgresql://USER:PASSWORD@HOST/DB?sslmode=require"
   ```

2. Drizzle config is `drizzle.config.ts` (or apply the checked-in SQL migrations in `src/db/migrations/`). Push the schema from `src/db/schema.ts`:

   ```powershell
   npx drizzle-kit push
   ```

   For a generated SQL migration instead of a direct push:

   ```powershell
   npx drizzle-kit generate
   npx drizzle-kit migrate
   ```

3. Verify tables exist (`users`, `sessions`, `jobs`, `creations`) and check `/api/health` on your deployment.

> Keep the local `.env.local` and the shell `DATABASE_URL` pointed at the same Neon database during migrations, then remove the shell variable if you want to test the JSON-blob fallback.

---

## 7. Post-deploy checklist

- [ ] `GET /api/health` returns expected storage and DB modes
- [ ] `GET /api/models` shows real providers with honest reasons
- [ ] `AUTH_SECRET` is set for both Preview and Production
- [ ] Registration, sign-in, sign-out work; session cookie is `HttpOnly; Secure; SameSite=Lax` on HTTPS
- [ ] One successful generation, gallery listing, favourite, download, delete
- [ ] Another user cannot read a first user's job or creation (404)
- [ ] Security headers present: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, `Content-Security-Policy`, `Strict-Transport-Security`
- [ ] No paid Vercel add-ons, Pro plans, or `OPENAI_API_KEY` set (unless consciously opted in)
- [ ] Usage stays within Blob 1 GB, Neon 100 CU-h, and ZeroGPU daily quota

---

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| `AUTH_SECRET is required in production` | Add `AUTH_SECRET` to Vercel Production env and redeploy. |
| Generated images vanish after refresh | `BLOB_READ_WRITE_TOKEN` unset on Vercel; local `storage/` is ephemeral. |
| Every generation returns 503 | No provider configured, or `GET /api/models` shows a missing checkpoint / env var. |
| ZeroGPU queue / quota error | Daily quota exhausted (2 min anonymous / 5 min free); wait 24 h from first use or use a local FastAPI worker. |
| 504 `FUNCTION_INVOCATION_TIMEOUT` | Upstream inference exceeded 300 s; lower steps/resolution or `INFERENCE_TIMEOUT_MS`. |
| CI fails at `npm ci` | `package-lock.json` is not committed; run `npm install` and commit it. |
| DB connection error | Check `DATABASE_URL` SSL parameters (`?sslmode=require`) and run `npx drizzle-kit push`. |
