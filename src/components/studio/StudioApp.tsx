"use client";

import { Brush, Download, Maximize2, Menu, RefreshCw, Search, Settings2, Star, Undo2, Upload, Wand2, X, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Badge, Button, LinkButton, cx } from "@/components/ui";
import { useJob } from "@/hooks/useJob";
import type { ModelStatus } from "@/lib/models";
import type { Interpretation } from "@/lib/prompt";
import {
  BRIEF_FIELDS,
  DEFAULT_SETTINGS,
  MODE_BY_ID,
  type StudioModeId,
  type StudioSettings,
  type BriefField,
} from "@/lib/studio-modes";
import { api, creationToFile, urlToFile, type Creation } from "@/services/api";
import { ImageUploader } from "./ImageUploader";
import { BeforeAfterSlider, ImageCanvas, exportMask, type Stroke } from "./ImageCanvas";
import { BriefForm, DownloadButton, GenerationProgress, GenerationSettings, PromptBox, StyleShowcase } from "./controls";
import { ImageGallery } from "./ImageGallery";
import { Sidebar } from "./Sidebar";

type Source = { file: File; url: string };
type Brief = Record<string, string>;

const SUBMIT_LABELS: Partial<Record<StudioModeId, string>> = {
  create: "Generate",
  edit: "Apply edit",
  styles: "Transform",
  background: "Apply",
  logo: "Generate logos",
  poster: "Generate design",
};

const TASK_OPTIONS = [
  { value: "", label: "All tasks" },
  { value: "generate", label: "Text-to-image" },
  { value: "edit", label: "Image editing" },
  { value: "inpaint", label: "Inpainting" },
  { value: "background-replace", label: "Background replace" },
  { value: "background-remove", label: "Background remove" },
  { value: "upscale", label: "Upscaling" },
  { value: "logo", label: "Logo" },
  { value: "poster", label: "Poster" },
  { value: "product", label: "Product" },
];

function defaultBrief(kind?: "logo" | "poster" | "product"): Brief {
  if (!kind) return {};
  const out: Brief = {};
  for (const field of BRIEF_FIELDS[kind]) {
    if (field.type === "select" && field.options?.[0]) out[field.key] = field.options[0];
  }
  return out;
}

export function StudioApp({ mode }: { mode: StudioModeId }) {
  const cfg = MODE_BY_ID[mode];
  const router = useRouter();
  const jobState = useJob();
  const { track: trackJob, reset: resetJob } = jobState;

  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [source, setSource] = useState<Source | null>(null);
  const [prompt, setPrompt] = useState("");
  const [negative, setNegative] = useState("");
  const [showNegative, setShowNegative] = useState(false);
  const [settings, setSettings] = useState<StudioSettings>({ ...DEFAULT_SETTINGS, style: cfg.defaultStyle });
  const [brief, setBrief] = useState<Brief>(() => defaultBrief(cfg.brief));
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [painting, setPainting] = useState(false);
  const [imageSize, setImageSize] = useState<{ w: number; h: number } | null>(null);
  const [result, setResult] = useState<Creation | null>(null);
  const [compare, setCompare] = useState(false);
  const [session, setSession] = useState<Creation[]>([]);
  const [interp, setInterp] = useState<Interpretation | null>(null);
  const [liveInterp, setLiveInterp] = useState<Interpretation | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [models, setModels] = useState<ModelStatus[]>([]);

  const busy = submitting || jobState.busy;
  const special = cfg.id === "creations" || cfg.id === "favorites" || cfg.id === "settings";

  const setSourceFile = useCallback(
    (file: File) => {
      const url = URL.createObjectURL(file);
      setSource((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { file, url };
      });
      setStrokes([]);
      setPainting(false);
      setImageSize(null);
      setResult(null);
      setCompare(false);
      setInterp(null);
      setFormError(null);
      resetJob();
    },
    [resetJob],
  );

  // Pick up prompts from the landing page, images handed over from the homepage, or "Edit" from the library.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialPrompt = params.get("prompt");
    if (initialPrompt) queueMicrotask(() => setPrompt(initialPrompt.slice(0, 2000)));
    const sourceId = params.get("source");
    if (sourceId) {
      creationToFile(sourceId, `creation-${sourceId.slice(0, 8)}.png`)
        .then(setSourceFile)
        .catch(() => setFormError("Could not open that creation."));
    }
    const handoff = sessionStorage.getItem("pixelsgen:handoff");
    if (handoff) {
      sessionStorage.removeItem("pixelsgen:handoff");
      urlToFile(handoff, "upload.jpg")
        .then(setSourceFile)
        .catch(() => setFormError("Could not load the image you uploaded."));
    }
    api.models().then((d) => setModels(d.models)).catch(() => setModels([]));
  }, [setSourceFile]);

  // Live interpretation preview while typing.
  const hasSource = source !== null;
  const maskCount = strokes.length;
  useEffect(() => {
    if (!cfg.promptable || !prompt.trim()) {
      const timer = setTimeout(() => setLiveInterp(null), 0);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      api
        .interpret({ prompt, hasImage: hasSource, hasMask: maskCount > 0, style: settings.style })
        .then(setLiveInterp)
        .catch(() => setLiveInterp(null));
    }, 350);
    return () => clearTimeout(timer);
  }, [prompt, hasSource, maskCount, settings.style, cfg.promptable]);

  function clearSource() {
    setSource(null);
    setStrokes([]);
    setPainting(false);
    setImageSize(null);
    setResult(null);
    setCompare(false);
    resetJob();
  }

  function onDone(done: { results: Creation[]; interpretation: Interpretation | null }, hadSource: boolean) {
    const first = done.results[0] ?? null;
    if (first) {
      setResult(first);
      setSession((prev) => [...done.results, ...prev].slice(0, 60));
    }
    setCompare(hadSource && first !== null);
    setInterp(done.interpretation);
  }

  async function submit() {
    setFormError(null);
    if (cfg.needsImage && !source) {
      setFormError("Upload an image to get started.");
      return;
    }
    if (cfg.id === "create" && !prompt.trim()) {
      setFormError("Describe the image you want to create.");
      return;
    }
    const hadSource = source !== null;
    setSubmitting(true);
    try {
      const common = {
        aspectRatio: settings.aspect,
        quality: settings.quality,
        count: settings.count,
        model: settings.model,
        negativePrompt: negative,
        style: settings.style,
      };
      let job: { id: string };

      if (cfg.id === "logo") {
        job = await api.logo({ brief, prompt, ...common });
      } else if (cfg.id === "poster") {
        job = await api.poster({ brief, prompt, ...common });
      } else if (!cfg.needsImage) {
        job = await api.generate({ prompt, ...common });
      } else {
        if (!source) throw new Error("Upload an image first.");
        const text = prompt.trim();
        const form = new FormData();
        form.append("image", source.file, source.file.name);
        let endpoint = "/api/edit";

        if (cfg.id === "background") {
          endpoint = /\bremove\b/i.test(text) && !/replace|change|swap/i.test(text) ? "/api/background/remove" : "/api/background/replace";
        }
        if (cfg.id === "edit" && strokes.length > 0 && imageSize) {
          if (!text) throw new Error("Describe what should appear in the painted area.");
          form.append("mask", await exportMask(strokes, imageSize.w, imageSize.h), "mask.png");
          endpoint = "/api/inpaint";
        }
        if (cfg.id === "product") {
          form.append("task", "product");
          form.append("brief", JSON.stringify(brief));
        }
        if (text) form.append("prompt", text);
        for (const [key, value] of Object.entries(common)) {
          if (value !== undefined && value !== "") form.append(key, String(value));
        }
        job = await api.form(endpoint, form);
      }

      trackJob(job.id, (done) => onDone(done, hadSource));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSubmitting(false);
    }
  }

  async function runUpscale() {
    if (!result) return;
    setFormError(null);
    setSubmitting(true);
    try {
      const file = await urlToFile(result.url, "upscale-source.png");
      const form = new FormData();
      form.append("image", file, file.name);
      form.append("prompt", "Enhance fine detail and sharpness");
      const job = await api.form("/api/upscale", form);
      trackJob(job.id, (done) => onDone(done, true));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Upscaling failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function openInEditor(item: Creation) {
    if (cfg.id === "edit") {
      try {
        setSourceFile(await creationToFile(item.id));
      } catch {
        setFormError("Could not open that image.");
      }
      return;
    }
    router.push(`/studio/edit?source=${item.id}`);
  }

  async function toggleFavorite(item: Creation) {
    const updated = await api.setFavorite(item.id, !item.favorite).catch(() => null);
    if (!updated) return;
    setResult((r) => (r && r.id === item.id ? { ...r, favorite: updated.favorite } : r));
    setSession((list) => list.map((x) => (x.id === item.id ? { ...x, favorite: updated.favorite } : x)));
  }

  // ---- Center stage ----
  let stage: ReactNode;
  if (result && source && compare) {
    stage = <BeforeAfterSlider beforeSrc={source.url} afterSrc={result.url} />;
  } else if (result) {
    stage = <img src={result.url} alt={result.title} className="max-h-[62vh] w-auto max-w-full rounded-xl object-contain shadow-2xl shadow-black/50" />;
  } else if (source) {
    stage = (
      <ImageCanvas
        src={source.url}
        painting={painting && cfg.id === "edit"}
        strokes={strokes}
        onStrokesChange={setStrokes}
        onImageSize={(w, h) => setImageSize({ w, h })}
      />
    );
  } else if (cfg.needsImage) {
    stage = <ImageUploader onFile={setSourceFile} className="w-full max-w-2xl" />;
  } else {
    stage = (
      <div className="grid aspect-[4/3] w-full max-w-2xl place-items-center rounded-2xl border border-dashed border-white/10 bg-[radial-gradient(circle_at_50%_40%,rgba(251,191,36,0.06),transparent_60%)] p-8 text-center">
        <div>
          <p className="text-sm font-medium text-zinc-300">Your canvas is empty</p>
          <p className="mt-1 text-xs text-zinc-500">Describe an idea below and generate. Results appear here.</p>
        </div>
      </div>
    );
  }

  const hasStage = true;
  const showUploadTools = cfg.needsImage && source !== null;

  if (special) {
    return (
      <div className="flex min-h-screen bg-zinc-950 text-zinc-100">
        <Sidebar active={cfg.id} open={menuOpen} onClose={() => setMenuOpen(false)} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Header title={cfg.label} description={cfg.description} onMenu={() => setMenuOpen(true)} />
          {cfg.id === "settings" ? (
            <SettingsView models={models} />
          ) : (
            <LibraryView favoritesOnly={cfg.id === "favorites"} onEdit={openInEditor} />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-zinc-950 text-zinc-100">
      <Sidebar active={cfg.id} open={menuOpen} onClose={() => setMenuOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          title={cfg.label}
          description={cfg.description}
          onMenu={() => setMenuOpen(true)}
          rightAction={
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/10 px-3 text-xs text-zinc-300 hover:bg-white/5 xl:hidden"
            >
              <Settings2 className="h-4 w-4" /> Settings
            </button>
          }
        />

        <div className="grid min-h-0 flex-1 xl:grid-cols-[minmax(0,1fr)_300px]">
          <main className="min-w-0 space-y-4 p-4 lg:p-6">
            {showUploadTools && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className={cx("inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-white/[0.05] px-3 text-xs text-zinc-200 hover:bg-white/10")}>
                    <Upload className="h-3.5 w-3.5" /> Replace image
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) setSourceFile(f);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {cfg.id === "edit" && !result && (
                    <Button size="sm" variant={painting ? "primary" : "secondary"} onClick={() => setPainting((p) => !p)}>
                      <Brush className="h-3.5 w-3.5" /> {painting ? "Painting mask" : "Paint mask"}
                    </Button>
                  )}
                  {maskCount > 0 && !result && (
                    <Button size="sm" variant="ghost" onClick={() => setStrokes([])}>
                      <Undo2 className="h-3.5 w-3.5" /> Clear mask
                    </Button>
                  )}
                </div>
                <Button size="sm" variant="ghost" onClick={clearSource}>
                  <X className="h-3.5 w-3.5" /> Remove image
                </Button>
              </div>
            )}

            {hasStage && (
              <div className="relative flex min-h-[340px] items-center justify-center overflow-hidden rounded-2xl border border-white/[0.07] bg-zinc-900/40 p-3 sm:p-6">
                {busy && (
                  <div className="pointer-events-none absolute inset-0 z-10 bg-zinc-950/30 backdrop-blur-[1px]">
                    <div className="skeleton absolute inset-0 opacity-40" />
                  </div>
                )}
                {stage}
              </div>
            )}

            {result && (
              <div className="flex flex-wrap items-center gap-2">
                <DownloadButton href={result.downloadUrl} />
                <Button size="sm" variant="secondary" onClick={submit} disabled={busy}>
                  <RefreshCw className="h-3.5 w-3.5" /> Regenerate
                </Button>
                <Button size="sm" variant="secondary" onClick={() => openInEditor(result)} disabled={busy}>
                  <Wand2 className="h-3.5 w-3.5" /> Edit
                </Button>
                <Button size="sm" variant="secondary" onClick={runUpscale} disabled={busy}>
                  <Maximize2 className="h-3.5 w-3.5" /> Upscale
                </Button>
                <Button size="sm" variant={result.favorite ? "danger" : "secondary"} onClick={() => toggleFavorite(result)}>
                  <Star className={cx("h-3.5 w-3.5", result.favorite && "fill-current")} /> {result.favorite ? "Favorited" : "Favorite"}
                </Button>
                {source && (
                  <Button size="sm" variant="ghost" onClick={() => setCompare((c) => !c)}>
                    {compare ? "Show result only" : "Compare with original"}
                  </Button>
                )}
                <span className="ml-auto text-xs text-zinc-500">
                  {result.width}×{result.height} · {result.model}
                </span>
              </div>
            )}

            {cfg.brief && (
              <BriefForm
                fields={BRIEF_FIELDS[cfg.brief] as BriefField[]}
                values={brief}
                onChange={(key, value) => setBrief((b) => ({ ...b, [key]: value }))}
              />
            )}

            {cfg.id === "styles" && !result && (
              <div className="space-y-3">
                <p className="text-xs font-medium uppercase tracking-[0.14em] text-zinc-500">Choose a style</p>
                <StyleShowcase value={settings.style} onPick={(id) => setSettings((s) => ({ ...s, style: id }))} />
              </div>
            )}

            {cfg.promptable && (
              <PromptBox
                value={prompt}
                onChange={setPrompt}
                placeholder={cfg.placeholder}
                examples={cfg.examples}
                onSubmit={submit}
                submitLabel={SUBMIT_LABELS[cfg.id] ?? "Generate"}
                busy={busy}
                interpretation={liveInterp}
                negative={negative}
                onNegativeChange={setNegative}
                showNegative={showNegative}
                onToggleNegative={() => setShowNegative((v) => !v)}
              />
            )}

            {cfg.id === "product" && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.09] bg-zinc-900/70 p-3">
                <p className="text-xs text-zinc-500">Keeps your product&apos;s shape, colors and labels while changing the setting and light.</p>
                <Button variant="primary" onClick={submit} disabled={busy}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Create product shot
                </Button>
              </div>
            )}

            <GenerationProgress job={jobState.busy ? jobState.job : null} error={formError ?? jobState.error} submitting={submitting} />

            {session.length > 0 && (
              <section className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-medium uppercase tracking-[0.14em] text-zinc-500">This session</h2>
                  <Badge>{session.length} image{session.length === 1 ? "" : "s"}</Badge>
                </div>
                <ImageGallery
                  compact
                  items={session}
                  selectedId={result?.id}
                  onSelect={(c) => {
                    setResult(c);
                    setCompare(false);
                  }}
                  onFavorite={toggleFavorite}
                  onEdit={openInEditor}
                />
              </section>
            )}
          </main>

          <aside
            className={cx(
              "border-t border-white/[0.06] bg-zinc-950/60 py-2 xl:overflow-y-auto xl:border-l xl:border-t-0",
              settingsOpen ? "block" : "hidden xl:block",
            )}
          >
            <GenerationSettings
              settings={settings}
              onChange={setSettings}
              models={models}
              usesAspect={cfg.usesAspect}
              usesStyle={cfg.usesStyle}
              showCount={cfg.id !== "product" && cfg.id !== "background"}
              negativeVisible={showNegative}
              onToggleNegative={() => setShowNegative((v) => !v)}
            />
          </aside>
        </div>
      </div>
    </div>
  );
}

function Header({
  title,
  description,
  onMenu,
  rightAction,
}: {
  title: string;
  description: string;
  onMenu: () => void;
  rightAction?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-white/[0.06] bg-zinc-950/90 px-4 py-3 backdrop-blur lg:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button type="button" onClick={onMenu} className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 text-zinc-300 hover:bg-white/5 lg:hidden" aria-label="Open menu">
          <Menu className="h-4 w-4" />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold text-zinc-50 sm:text-base">{title}</h1>
          <p className="hidden truncate text-xs text-zinc-500 sm:block">{description}</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {rightAction}
        <LinkButton href="/" variant="ghost" size="sm" className="hidden sm:inline-flex">
          Exit studio
        </LinkButton>
      </div>
    </header>
  );
}

function LibraryView({ favoritesOnly, onEdit }: { favoritesOnly: boolean; onEdit: (c: Creation) => void }) {
  const [items, setItems] = useState<Creation[]>([]);
  const [q, setQ] = useState("");
  const [task, setTask] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      setLoading(true);
      api
        .gallery({ q: q || undefined, task: task || undefined, favorites: favoritesOnly })
        .then((d) => alive && setItems(d.items))
        .catch((e: Error) => alive && setError(e.message))
        .finally(() => alive && setLoading(false));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q, task, favoritesOnly]);

  async function toggleFavorite(item: Creation) {
    const updated = await api.setFavorite(item.id, !item.favorite).catch(() => null);
    if (!updated) return;
    if (favoritesOnly && !updated.favorite) setItems((list) => list.filter((x) => x.id !== item.id));
    else setItems((list) => list.map((x) => (x.id === item.id ? { ...x, favorite: updated.favorite } : x)));
  }

  async function remove(item: Creation) {
    if (!window.confirm("Delete this image permanently?")) return;
    try {
      await api.remove(item.id);
      setItems((list) => list.filter((x) => x.id !== item.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed.");
    }
  }

  return (
    <div className="space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap gap-2">
        <label className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by title or prompt"
            className="h-10 w-full rounded-xl border border-white/[0.09] bg-zinc-900/60 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-white/25 focus:outline-none"
          />
        </label>
        <select
          value={task}
          onChange={(e) => setTask(e.target.value)}
          className="h-10 rounded-xl border border-white/[0.09] bg-zinc-900/60 px-3 text-sm text-zinc-200 focus:outline-none"
        >
          {TASK_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="text-sm text-red-300">{error}</p>}
      {loading ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="skeleton aspect-square rounded-xl" />
          ))}
        </div>
      ) : (
        <ImageGallery
          items={items}
          onFavorite={toggleFavorite}
          onDelete={remove}
          onEdit={onEdit}
          emptyText={favoritesOnly ? "No favorites yet. Star an image to keep it here." : "Your library is empty. Generate or edit an image to see it here."}
        />
      )}
    </div>
  );
}

function SettingsView({ models }: { models: ModelStatus[] }) {
  return (
    <div className="max-w-4xl space-y-6 p-4 lg:p-6">
      <section className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <h2 className="text-sm font-semibold text-zinc-100">Model registry</h2>
        <p className="mt-1 text-xs leading-relaxed text-zinc-500">
          Availability is computed from environment variables and checkpoint files. Models that are not configured are never simulated; requests that need them return an explicit error.
        </p>
        <div className="mt-4 divide-y divide-white/[0.06]">
          {models.length === 0 && <p className="py-4 text-sm text-zinc-500">Loading registry…</p>}
          {models.map((m) => (
            <div key={m.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium text-zinc-100">{m.name}</p>
                <p className="mt-0.5 text-xs text-zinc-500">{m.description}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {m.categories.map((c) => (
                    <Badge key={c}>{c}</Badge>
                  ))}
                  <Badge>{m.vramGB ? `~${m.vramGB} GB VRAM` : "Cloud (no local VRAM)"}</Badge>
                </div>
              </div>
              <div className="shrink-0 text-xs sm:max-w-[260px] sm:text-right">
                <Badge tone={m.available ? "green" : "amber"}>{m.available ? "Available" : "Not configured"}</Badge>
                <p className="mt-1.5 text-zinc-500">{m.reason}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <h2 className="text-sm font-semibold text-zinc-100">Configuration</h2>
        <p className="mt-1 text-xs text-zinc-500">Add these to your <code className="text-zinc-300">.env</code> file and restart the server.</p>
        <pre className="mt-3 overflow-x-auto rounded-xl border border-white/[0.06] bg-zinc-950 p-4 text-xs leading-relaxed text-zinc-300">
{`OPENAI_API_KEY=sk-...          # enables text-to-image, editing, inpainting
OPENAI_IMAGE_MODEL=gpt-image-1 # optional override
LOCAL_DIFFUSERS_URL=           # reserved: local SDXL / inpainting worker
LOCAL_UPSCALER_URL=            # reserved: Real-ESRGAN worker
LOCAL_SEGMENTATION_URL=        # reserved: BiRefNet worker`}
        </pre>
      </section>
      <section className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <h2 className="text-sm font-semibold text-zinc-100">Default preferences</h2>
        <p className="mt-1 text-xs text-zinc-500">Generation settings reset to Square · Standard quality · 1 image when you open a studio tool. Accounts (saved preferences) are on the roadmap.</p>
        <div className="mt-3 flex gap-2">
          <Download className="h-4 w-4 text-zinc-500" />
          <span className="text-xs text-zinc-400">Downloads are saved as PNG files by your browser.</span>
        </div>
      </section>
    </div>
  );
}
