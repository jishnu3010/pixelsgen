# PixelForge AI

A premium, dark-first AI creative studio: text-to-image generation, natural-language photo editing,
background replacement, masked inpainting, Ghibli-inspired transformations, logo / poster / product
studios, and a personal creations library.

Built with **Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Framer Motion, Lucide**,
and **PostgreSQL + Drizzle ORM** for persistence.

---

## Features

| Area | What works in this build |
| --- | --- |
| Landing page | Hero with prompt + photo upload, example prompts, sample gallery with category filters, tools grid, how-it-works, features, CTA, footer |
| Create Image | Text-to-image, negative prompt, aspect ratio, quality, 1–4 variations, style, model select, progress, download |
| Edit Image | Upload (drag & drop), natural-language edits, paint a mask for inpainting, before/after slider, regenerate, favorite, open-in-editor |
| AI Styles / Ghibli Studio | Style showcase with sample artwork, prompt-driven style transfer, before/after comparison |
| Background Editor | Remove or replace background (routed by the prompt interpreter) |
| Logo Studio | Brand brief (name, industry, description, colors, style, icon) → concepts. SVG export is **not** offered (no vectorizer configured) |
| Poster Studio | Brief + preset canvas formats (marketing/event poster, Instagram post/story, YouTube thumbnail, banner, product ad, business card) |
| Product Photography | Product brief (background, lighting, notes) applied to an uploaded product photo |
| My Creations / Favorites | Library grid, search, task filter, favorite, details modal, download, delete, reopen for editing |
| Settings | Live model registry with availability and reasons, configuration reference |
| Upscale | Button wired to `/api/upscale`; returns an explicit *not configured* error until a super-resolution model is set up |
| Accounts | Not implemented (P3). Sign In page is an honest placeholder; the library is shared on the server |

### Honest status of AI models

Nothing is faked. Each capability is backed by a registry entry in `src/lib/models.ts`:

* **GPT Image (OpenAI API)** — implemented adapter (`src/lib/providers.ts`). Used for text-to-image,
  prompt-based editing, background replace/remove (prompt-based) and masked inpainting. Requires `OPENAI_API_KEY`.
* **Local SDXL, SD-Inpainting, ControlNet, BiRefNet, Real-ESRGAN, GFPGAN** — registered with checkpoint paths
  and required worker URLs. They report *Not configured* (or *adapter not implemented in this build*) and
  requests that need them return HTTP 503 with the reason. No placeholder images are ever returned.

Anything requiring a GPU (local Diffusers checkpoints, Real-ESRGAN, BiRefNet, GFPGAN) is **not** running in
this build. The places to plug them in are documented in the registry and in the adapter section below.

---

## Architecture

```
src/
├── app/
│   ├── (marketing)/          Landing, Explore, AI Tools, Pricing, Sign In (navbar + footer)
│   ├── studio/[tool]/        Studio workspace (one component, one route per tool)
│   ├── api/                  Route handlers (the backend)
│   │   ├── generate/         POST  text-to-image
│   │   ├── edit/             POST  image-to-image (prompt interpreter routes the task)
│   │   ├── inpaint/          POST  image + mask + prompt
│   │   ├── background/remove POST  background removal
│   │   ├── background/replace POST background replacement
│   │   ├── upscale/          POST  super-resolution (needs worker)
│   │   ├── logo/generate/    POST  logo concepts from a brief
│   │   ├── poster/generate/  POST  poster / design from a brief + format
│   │   ├── jobs/[id]/        GET   job status, progress, results
│   │   ├── gallery/          GET   library (q, favorites, task)
│   │   ├── gallery/[id]/     GET / PATCH (favorite) / DELETE
│   │   ├── gallery/[id]/file GET   image bytes (?download=1 for attachment)
│   │   ├── models/           GET   model registry + provider status
│   │   ├── interpret/        POST  prompt intelligence preview
│   │   └── health/           GET   database health check
├── components/
│   ├── ui.tsx                Button, LinkButton, Badge, Logo, SectionTitle
│   ├── layout/               Navbar, Footer
│   ├── landing/sections.tsx  Hero, gallery, tools, how-it-works, features, CTA
│   └── studio/               Sidebar, StudioApp (workspace), ImageUploader, ImageCanvas (+ mask,
│                             BeforeAfterSlider), ImageGallery, controls (PromptBox, StyleSelector,
│                             ModelSelector, GenerationSettings, GenerationProgress, DownloadButton, BriefForm)
├── hooks/useJob.ts           Polls GET /api/jobs/{id}
├── services/api.ts           Typed client for all endpoints
├── lib/
│   ├── models.ts             Model registry, availability, resolveModel()
│   ├── prompt.ts             Prompt intelligence: task, style, preservation, routing, prompt builders
│   ├── providers.ts          Cloud image adapter (OpenAI Images generations/edits)
│   ├── creations.ts          Jobs (run after response via next/server `after`), storage, library queries
│   ├── pipelines.ts          Request → validation → interpretation → model → job
│   ├── http.ts               AppError, JSON/multipart readers, upload limits (10 MB, PNG/JPEG/WebP)
│   ├── studio-modes.ts       Shared mode/brief/format configuration (pure)
│   └── samples.ts            Showcase artwork metadata
└── db/
    ├── index.ts              Drizzle + pg pool (DATABASE_URL)
    └── schema.ts             creations, jobs tables
public/samples/               Original sample artwork (generated for this project)
generated/                    Stored outputs (git-ignored)
uploads/                      Reserved for persisted uploads (git-ignored)
checkpoints/                  Local model checkpoints (git-ignored)
tests/smoke.sh                Endpoint smoke tests
```

### Generation flow

1. The UI posts to an endpoint (`/api/generate`, `/api/edit`, …) and receives `202 { id }`.
2. The pipeline validates input, runs the **prompt interpreter** (task, style, subject preservation,
   output type, enhanced prompt) and resolves a **model** from the registry. If none is configured the
   request fails with `503` immediately.
3. A `jobs` row is created and processing continues after the response (`after()`), updating
   `status`, `progress` and `stage`.
4. The UI polls `GET /api/jobs/{id}` until `succeeded` (results are returned) or `failed` (error shown).

### Prompt intelligence

`src/lib/prompt.ts` maps natural language to a route:

| Input | Route |
| --- | --- |
| No image | `generate` (text-to-image) |
| Image + "upscale / 4x" | `upscale` |
| Image + "background" + "remove/isolate" | `background-remove` |
| Image + "background" + change/replace | `background-replace` |
| Image + painted mask | `inpaint` |
| Otherwise | `edit` |

Style keywords ("Ghibli", "hand-painted", "90s", "cinematic", "anime", "watercolor", …) select a style
descriptor. Edits preserve the subject unless told otherwise. The UI shows the interpretation live.

---

## Setup

Requirements: Node.js 20+, PostgreSQL 14+ running locally.

```bash
cp .env.example .env          # then edit DATABASE_URL and OPENAI_API_KEY
npm install
npx drizzle-kit push          # creates the creations and jobs tables
npm run dev                   # http://localhost:3000
```

Production:

```bash
npm run build && npm run start
```

### Environment variables

See `.env.example`:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `OPENAI_API_KEY` | Enables text-to-image, editing, inpainting, background tools (server-side only) |
| `OPENAI_IMAGE_MODEL` | Optional, defaults to `gpt-image-1` |
| `LOCAL_DIFFUSERS_URL`, `LOCAL_UPSCALER_URL`, `LOCAL_SEGMENTATION_URL`, `LOCAL_FACE_URL` | Reserved for local GPU workers |

API keys are read only in server code (`src/lib/providers.ts`) and are never sent to the browser.

---

## Testing

1. Type and build checks:
   ```bash
   npx next typegen && npx tsc --noEmit && npm run build
   ```
2. Start the server (`npm run start`), then run the smoke suite:
   ```bash
   BASE_URL=http://localhost:3000 ./tests/smoke.sh
   ```
3. Manual workflow checks (with `OPENAI_API_KEY` set):
   * **Create:** Create Image → enter a prompt → Generate → progress → Download.
   * **Edit:** Upload a photo → "Replace the background with a beach at sunset while keeping the person unchanged" → Compare with original.
   * **Inpaint:** Edit Image → Paint mask over an object → "Remove it and fill the area naturally" → Apply.
   * **Ghibli:** AI Styles → upload → pick Ghibli-inspired → Transform → drag the comparison slider.
   * **Library:** My Creations → search, favorite, open details, Edit, Delete.
   * Without a key every generation shows a clear *not configured* message (the expected behaviour).

---

## Known limitations

* No Python/FastAPI service is included in this build; the backend is implemented as Next.js route
  handlers with the same endpoint contracts. The `src/lib/models.ts` + `src/lib/providers.ts` split is the
  seam for adding a separate inference worker.
* Local checkpoints (SDXL, inpainting, ControlNet), upscaling, segmentation and face restoration require a
  GPU worker and are not running.
* Logo SVG export requires a vectorization workflow (not configured); logos are raster PNG.
* Text rendered inside generated posters is not guaranteed to be spelled correctly by image models.
* No authentication: the library is shared by everyone who can reach the server.
* Background removal without a segmentation model is prompt-based and may alter edges.
