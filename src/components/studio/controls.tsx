"use client";

import { AlertTriangle, CheckCircle2, Download, Loader2, Sparkles } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  ASPECT_LABELS,
  ASPECT_RATIOS,
  BRIEF_FIELDS,
  QUALITIES,
  QUALITY_LABELS,
  outputSize,
  type AspectRatio,
  type BriefField,
  type Quality,
  type StudioSettings,
} from "@/lib/studio-modes";
import { STYLE_PRESETS, type Interpretation } from "@/lib/prompt";
import type { ModelStatus } from "@/lib/models";
import type { JobInfo } from "@/services/api";
import { Badge, Button, cx } from "@/components/ui";

/* ---------- Prompt ---------- */

export function PromptBox({
  value,
  onChange,
  placeholder,
  examples = [],
  onSubmit,
  submitLabel = "Generate",
  busy,
  disabled,
  interpretation,
  negative,
  onNegativeChange,
  showNegative,
  onToggleNegative,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  examples?: string[];
  onSubmit: () => void;
  submitLabel?: string;
  busy: boolean;
  disabled?: boolean;
  interpretation: Interpretation | null;
  negative: string;
  onNegativeChange: (v: string) => void;
  showNegative: boolean;
  onToggleNegative: () => void;
}) {
  return (
    <div className="rounded-2xl border border-white/[0.09] bg-zinc-900/70 p-3 shadow-xl shadow-black/30 transition-colors focus-within:border-white/20">
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            if (!busy && !disabled) onSubmit();
          }
        }}
        rows={3}
        maxLength={2000}
        placeholder={placeholder}
        className="w-full resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
      />
      {showNegative && (
        <input
          value={negative}
          onChange={(e) => onNegativeChange(e.target.value)}
          maxLength={1000}
          placeholder="Negative prompt: things to avoid (e.g. blurry, extra fingers, text)"
          className="mt-1 w-full rounded-lg border border-white/[0.07] bg-zinc-950/50 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-600 focus:border-white/20 focus:outline-none"
        />
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleNegative}
            className="rounded-lg px-2 py-1 text-xs text-zinc-400 transition hover:bg-white/[0.05] hover:text-zinc-200"
          >
            {showNegative ? "Hide negative prompt" : "+ Negative prompt"}
          </button>
          {interpretation && (
            <Badge tone="amber">
              <Sparkles className="h-3 w-3" /> {interpretation.summary}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-[11px] text-zinc-600 sm:inline">{value.length}/2000 · ⌘/Ctrl + Enter</span>
          <Button variant="primary" onClick={onSubmit} disabled={busy || disabled}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {busy ? "Working…" : submitLabel}
          </Button>
        </div>
      </div>
      {examples.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2 px-1">
          {examples.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => onChange(ex)}
              className="max-w-full truncate rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-xs text-zinc-400 transition hover:border-white/20 hover:text-zinc-100"
              title={ex}
            >
              {ex.length > 62 ? `${ex.slice(0, 60)}…` : ex}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Style ---------- */

export function StyleSelector({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {STYLE_PRESETS.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onChange(s.id)}
          className={cx(
            "rounded-lg border px-2.5 py-2 text-left text-xs transition-all duration-200",
            value === s.id
              ? "border-amber-300/50 bg-amber-300/10 text-amber-100"
              : "border-white/[0.07] bg-white/[0.02] text-zinc-400 hover:border-white/15 hover:text-zinc-200",
          )}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}

/** Visual style chooser with real sample artwork (AI Styles page). */
export function StyleShowcase({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  const styles = STYLE_PRESETS.filter((s) => s.sample);
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {styles.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onPick(s.id)}
          className={cx(
            "group overflow-hidden rounded-2xl border text-left transition-all duration-300",
            value === s.id ? "border-amber-300/60 shadow-lg shadow-amber-950/30" : "border-white/[0.08] hover:border-white/20",
          )}
        >
          <div className="aspect-[4/3] overflow-hidden bg-zinc-900">
            <img src={s.sample} alt={`${s.label} example`} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" loading="lazy" />
          </div>
          <div className="flex items-center justify-between px-3 py-2.5">
            <span className="text-sm font-medium text-zinc-100">{s.label}</span>
            {value === s.id && <CheckCircle2 className="h-4 w-4 text-amber-300" />}
          </div>
        </button>
      ))}
    </div>
  );
}

/* ---------- Model ---------- */

export function ModelSelector({ value, onChange, models }: { value: string; onChange: (v: string) => void; models: ModelStatus[] }) {
  const generative = models.filter((m) => m.categories.some((c) => c === "text-to-image" || c === "image-to-image" || c === "inpainting"));
  return (
    <div className="space-y-2">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-xl border border-white/[0.09] bg-zinc-950/60 px-3 text-sm text-zinc-200 focus:border-white/25 focus:outline-none"
      >
        <option value="auto">Auto (best available)</option>
        {generative.map((m) => (
          <option key={m.id} value={m.id} disabled={!m.available}>
            {m.name}
            {m.available ? "" : " — not configured"}
          </option>
        ))}
      </select>
      {models.length === 0 && <p className="text-[11px] text-zinc-500">Loading model registry…</p>}
      {value !== "auto" && models.find((m) => m.id === value && !m.available) && (
        <p className="flex gap-1.5 text-[11px] text-amber-300/90">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          {models.find((m) => m.id === value)?.reason}
        </p>
      )}
    </div>
  );
}

/* ---------- Right settings panel ---------- */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2.5 border-b border-white/[0.06] py-4 last:border-0">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">{title}</h3>
      {children}
    </section>
  );
}

export function GenerationSettings({
  settings,
  onChange,
  models,
  usesAspect,
  usesStyle,
  showCount,
  negativeVisible,
  onToggleNegative,
}: {
  settings: StudioSettings;
  onChange: (next: StudioSettings) => void;
  models: ModelStatus[];
  usesAspect: boolean;
  usesStyle: boolean;
  showCount: boolean;
  negativeVisible: boolean;
  onToggleNegative: () => void;
}) {
  const dims = outputSize(settings.aspect);
  return (
    <div className="px-4">
      {usesAspect && (
        <Section title="Dimensions & aspect ratio">
          <div className="grid grid-cols-4 gap-1.5">
            {ASPECT_RATIOS.map((ar: AspectRatio) => (
              <button
                key={ar}
                type="button"
                onClick={() => onChange({ ...settings, aspect: ar })}
                className={cx(
                  "rounded-lg border py-2 text-center text-[11px] transition",
                  settings.aspect === ar ? "border-amber-300/50 bg-amber-300/10 text-amber-100" : "border-white/[0.07] text-zinc-400 hover:text-zinc-200",
                )}
                title={ASPECT_LABELS[ar]}
              >
                <span className="block font-medium">{ar}</span>
                <span className="block text-[10px] opacity-60">{ASPECT_LABELS[ar]}</span>
              </button>
            ))}
          </div>
          <p className="text-[11px] text-zinc-500">
            Output size: {dims.width} × {dims.height} px
          </p>
        </Section>
      )}

      <Section title="Resolution & quality">
        <div className="grid grid-cols-3 gap-1.5">
          {QUALITIES.map((q: Quality) => (
            <button
              key={q}
              type="button"
              onClick={() => onChange({ ...settings, quality: q })}
              className={cx(
                "rounded-lg border py-2 text-xs transition",
                settings.quality === q ? "border-amber-300/50 bg-amber-300/10 text-amber-100" : "border-white/[0.07] text-zinc-400 hover:text-zinc-200",
              )}
            >
              {QUALITY_LABELS[q]}
            </button>
          ))}
        </div>
      </Section>

      {showCount && (
        <Section title="Number of images">
          <div className="grid grid-cols-4 gap-1.5">
            {[1, 2, 3, 4].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onChange({ ...settings, count: n })}
                className={cx(
                  "rounded-lg border py-2 text-xs transition",
                  settings.count === n ? "border-amber-300/50 bg-amber-300/10 text-amber-100" : "border-white/[0.07] text-zinc-400 hover:text-zinc-200",
                )}
              >
                {n}
              </button>
            ))}
          </div>
        </Section>
      )}

      {usesStyle && (
        <Section title="Style">
          <StyleSelector value={settings.style} onChange={(style) => onChange({ ...settings, style })} />
        </Section>
      )}

      <Section title="Model">
        <ModelSelector value={settings.model} onChange={(model) => onChange({ ...settings, model })} models={models} />
      </Section>

      <Section title="Advanced">
        <button
          type="button"
          onClick={onToggleNegative}
          className="flex w-full items-center justify-between rounded-lg border border-white/[0.07] px-3 py-2 text-xs text-zinc-300 transition hover:border-white/15"
        >
          Negative prompt
          <span className={cx("h-4 w-7 rounded-full p-0.5 transition", negativeVisible ? "bg-amber-300/80" : "bg-white/15")}>
            <span className={cx("block h-3 w-3 rounded-full bg-white transition-transform", negativeVisible && "translate-x-3")} />
          </span>
        </button>
        <p className="text-[11px] leading-relaxed text-zinc-500">
          Seeds, sampler and CFG are model-specific and are exposed when a local checkpoint is configured.
        </p>
      </Section>
    </div>
  );
}

/* ---------- Downloads & progress ---------- */

export function DownloadButton({ href, label = "Download", className }: { href: string; label?: string; className?: string }) {
  return (
    <a
      href={href}
      download
      className={cx(
        "inline-flex h-9 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-3.5 text-sm font-medium text-zinc-100 transition hover:bg-white/10",
        className,
      )}
    >
      <Download className="h-4 w-4" />
      {label}
    </a>
  );
}

export function GenerationProgress({ job, error, submitting }: { job: JobInfo | null; error: string | null; submitting: boolean }) {
  if (!job && !error && !submitting) return null;
  const isFailed = Boolean(error);
  const isDone = job?.status === "succeeded";
  const progress = job?.progress ?? (submitting ? 5 : 0);
  return (
    <div
      className={cx(
        "rounded-2xl border p-4 transition-colors",
        isFailed ? "border-red-500/25 bg-red-500/[0.06]" : isDone ? "border-emerald-400/20 bg-emerald-400/[0.04]" : "border-white/[0.08] bg-zinc-900/60",
      )}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-sm">
          {isFailed ? (
            <AlertTriangle className="h-4 w-4 text-red-300" />
          ) : isDone ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-300" />
          ) : (
            <Loader2 className="h-4 w-4 animate-spin text-amber-300" />
          )}
          <span className={cx(isFailed ? "text-red-200" : "text-zinc-200")}>
            {isFailed ? "Generation could not complete" : isDone ? "Ready" : job?.stage ?? "Submitting request…"}
          </span>
        </div>
        <span className="text-xs tabular-nums text-zinc-500">{isFailed || isDone ? "" : `${progress}%`}</span>
      </div>
      {!isFailed && !isDone && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
          <div className="h-full rounded-full bg-gradient-to-r from-amber-300 to-orange-400 transition-all duration-700" style={{ width: `${progress}%` }} />
        </div>
      )}
      {isFailed && <p className="mt-2 text-sm leading-relaxed text-red-200/80">{error}</p>}
      {isFailed && /configured|not available/i.test(error ?? "") && (
        <p className="mt-2 text-xs text-zinc-400">
          Configure the provider in <code className="text-zinc-300">.env</code> — see{" "}
          <Link href="/studio/settings" className="text-amber-300 underline-offset-2 hover:underline">
            Settings → Model registry
          </Link>
          .
        </p>
      )}
      {job?.interpretation && !isFailed && (
        <p className="mt-2 text-xs text-zinc-500">
          Understood as: <span className="text-zinc-300">{job.interpretation.summary}</span> · Output: {job.interpretation.output}
          {job.interpretation.preserveSubject ? " · subject preserved" : ""}
        </p>
      )}
    </div>
  );
}

/* ---------- Structured briefs (logo, poster, product) ---------- */

export function BriefForm({
  fields,
  values,
  onChange,
}: {
  fields: BriefField[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
}) {
  const inputClass =
    "w-full rounded-xl border border-white/[0.09] bg-zinc-950/60 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-white/25 focus:outline-none";
  return (
    <div className="grid gap-3 rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-4 sm:grid-cols-2">
      {fields.map((f) => (
        <label key={f.key} className={cx("flex flex-col gap-1.5", f.type === "textarea" && "sm:col-span-2")}>
          <span className="text-xs font-medium text-zinc-400">{f.label}</span>
          {f.type === "select" ? (
            <select className={cx(inputClass, "h-10")} value={values[f.key] ?? f.options?.[0] ?? ""} onChange={(e) => onChange(f.key, e.target.value)}>
              {f.options?.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ) : f.type === "textarea" ? (
            <textarea className={cx(inputClass, "py-2")} rows={2} placeholder={f.placeholder} value={values[f.key] ?? ""} onChange={(e) => onChange(f.key, e.target.value)} />
          ) : (
            <input className={cx(inputClass, "h-10")} placeholder={f.placeholder} value={values[f.key] ?? ""} onChange={(e) => onChange(f.key, e.target.value)} />
          )}
        </label>
      ))}
    </div>
  );
}

export { BRIEF_FIELDS };
