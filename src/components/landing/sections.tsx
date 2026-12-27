"use client";

import { motion } from "framer-motion";
import { ArrowRight, Brush, Download, FolderOpen, GitCompare, Layers, LayoutTemplate, Package, Palette, PenTool, Sparkles, Upload, Wand2, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { Badge, Button, LinkButton, SectionTitle, cx } from "@/components/ui";
import { ImageUploader, downscaleToDataUrl, validateImageFile } from "@/components/studio/ImageUploader";
import { SAMPLES, SAMPLE_CATEGORIES } from "@/lib/samples";

const EXAMPLE_PROMPTS = [
  "Create a cinematic photograph of a futuristic city at sunset, ultra-detailed architecture, dramatic lighting.",
  "A ceramic teapot in a sunlit kitchen, soft morning haze, editorial product photo.",
  "Logo for a mountain coffee roaster, minimalist, amber and cream.",
  "Make this image look like a 90s photograph.",
];

const fadeUp = {
  initial: { opacity: 0, y: 18 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-60px" },
  transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] as const },
};

export function Hero() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [handoffBusy, setHandoffBusy] = useState(false);

  function generate(text?: string) {
    const value = (text ?? prompt).trim();
    router.push(value ? `/studio/create?prompt=${encodeURIComponent(value)}` : "/studio/create");
  }

  async function uploadAndEdit(file: File) {
    const problem = validateImageFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setHandoffBusy(true);
    try {
      const dataUrl = await downscaleToDataUrl(file);
      sessionStorage.setItem("pixelforge:handoff", dataUrl);
      const value = prompt.trim();
      router.push(value ? `/studio/edit?prompt=${encodeURIComponent(value)}` : "/studio/edit");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that image.");
      setHandoffBusy(false);
    }
  }

  return (
    <section className="relative overflow-hidden">
      <div className="pointer-events-none absolute inset-x-0 -top-24 h-[480px] bg-[radial-gradient(ellipse_at_top,rgba(251,191,36,0.10),transparent_60%)]" />
      <div className="relative mx-auto grid max-w-7xl gap-12 px-5 pb-16 pt-16 lg:grid-cols-[1.05fr_1fr] lg:px-8 lg:pb-24 lg:pt-24">
        <div>
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
            <Badge tone="amber">
              <Sparkles className="h-3 w-3" /> New: Ghibli-inspired studio & masked editing
            </Badge>
          </motion.div>
          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            className="mt-6 text-5xl font-semibold leading-[1.05] tracking-tight text-zinc-50 sm:text-6xl"
          >
            Your Imagination.
            <br />
            <span className="bg-gradient-to-r from-amber-200 via-amber-300 to-orange-400 bg-clip-text text-transparent">Powered by AI.</span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
            className="mt-6 max-w-xl text-lg leading-relaxed text-zinc-400"
          >
            Create stunning images, transform photographs, and bring your ideas to life with one creative AI studio.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="mt-8 rounded-2xl border border-white/[0.09] bg-zinc-900/60 p-3 shadow-2xl shadow-black/40"
          >
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) generate();
              }}
              rows={3}
              maxLength={2000}
              placeholder="Describe an image, or upload a photo and tell us what to change…"
              className="w-full resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
              aria-label="Image prompt"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={handoffBusy}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 text-sm text-zinc-200 transition hover:bg-white/[0.08] disabled:opacity-50"
              >
                <Upload className="h-4 w-4" /> {handoffBusy ? "Preparing…" : "Upload photo"}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadAndEdit(f);
                  e.target.value = "";
                }}
              />
              <Button variant="primary" size="lg" onClick={() => generate()}>
                <Sparkles className="h-4 w-4" /> Generate
              </Button>
            </div>
          </motion.div>
          {error && <p className="mt-2 text-sm text-red-300">{error}</p>}

          <div className="mt-5 flex flex-wrap gap-2">
            {EXAMPLE_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPrompt(p)}
                className="max-w-full truncate rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-400 transition hover:border-white/20 hover:text-zinc-100"
                title={p}
              >
                {p.length > 56 ? `${p.slice(0, 54)}…` : p}
              </button>
            ))}
          </div>
        </div>

        <ShowcaseCollage />
      </div>
    </section>
  );
}

function ShowcaseCollage() {
  const picks = [SAMPLES[0], SAMPLES[1], SAMPLES[3], SAMPLES[6]];
  return (
    <div className="relative grid grid-cols-2 gap-3 sm:gap-4">
      {picks.map((art, i) => (
        <motion.div
          key={art.id}
          initial={{ opacity: 0, y: 30, scale: 0.97 }}
          animate={{ opacity: 1, y: [0, -6, 0], scale: 1 }}
          transition={{
            opacity: { duration: 0.8, delay: 0.15 * i },
            scale: { duration: 0.8, delay: 0.15 * i },
            y: { duration: 6 + i, repeat: Infinity, ease: "easeInOut", delay: i * 0.4 },
          }}
          className={cx(
            "group relative overflow-hidden rounded-2xl border border-white/[0.08] bg-zinc-900 shadow-2xl shadow-black/50",
            i % 2 === 1 && "mt-10",
            i === 0 && "aspect-[4/5]",
            i === 1 && "aspect-[4/5]",
            i === 2 && "aspect-square",
            i === 3 && "aspect-square",
          )}
        >
          <img src={art.src} alt={art.title} className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-zinc-950/90 to-transparent p-4 pt-10">
            <p className="text-xs text-amber-200/90">{art.category}</p>
            <p className="text-sm font-medium text-zinc-100">{art.title}</p>
          </div>
        </motion.div>
      ))}
    </div>
  );
}

export function CreativeGallery() {
  const router = useRouter();
  const [filter, setFilter] = useState<string>("All");
  const items = filter === "All" ? SAMPLES : SAMPLES.filter((s) => s.category === filter);
  return (
    <section className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-28">
      <motion.div {...fadeUp}>
        <SectionTitle eyebrow="Creative examples" title="Made with PixelForge" subtitle="Portraits, illustrations, photography, products, posters and logos, all created inside the studio." />
      </motion.div>
      <div className="mt-8 flex flex-wrap justify-center gap-2">
        {["All", ...SAMPLE_CATEGORIES].map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setFilter(c)}
            className={cx(
              "rounded-full border px-3.5 py-1.5 text-xs transition",
              filter === c ? "border-amber-300/50 bg-amber-300/10 text-amber-100" : "border-white/[0.08] text-zinc-400 hover:text-zinc-100",
            )}
          >
            {c}
          </button>
        ))}
      </div>
      <motion.div layout className="mt-10 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
        {items.map((art) => (
          <motion.figure
            layout
            key={art.id}
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="group relative overflow-hidden rounded-2xl border border-white/[0.08] bg-zinc-900"
          >
            <div className="aspect-square overflow-hidden">
              <img src={art.src} alt={art.title} loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
            </div>
            <figcaption className="flex items-center justify-between gap-2 p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-zinc-100">{art.title}</p>
                <p className="text-xs text-zinc-500">{art.category}</p>
              </div>
              <button
                type="button"
                onClick={() => router.push(`/studio/create?prompt=${encodeURIComponent(art.prompt)}`)}
                className="shrink-0 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 opacity-100 transition hover:bg-white/5 lg:opacity-0 lg:group-hover:opacity-100"
              >
                Use prompt
              </button>
            </figcaption>
          </motion.figure>
        ))}
      </motion.div>
    </section>
  );
}

const TOOLS: { href: string; title: string; text: string; icon: typeof Sparkles }[] = [
  { href: "/studio/create", title: "Create Image", text: "Text-to-image with aspect ratios, quality levels, negative prompts and variations.", icon: Sparkles },
  { href: "/studio/edit", title: "Edit Image", text: "Describe changes in plain language. Paint a mask to remove or replace objects.", icon: Wand2 },
  { href: "/studio/styles", title: "Ghibli & AI Styles", text: "Hand-painted, 90s film, cinematic, anime and more, with before-and-after comparison.", icon: Palette },
  { href: "/studio/background", title: "Background Editor", text: "Remove or replace backgrounds while the subject stays intact.", icon: Layers },
  { href: "/studio/logo", title: "Logo Studio", text: "Brand brief to logo concepts: minimalist, modern, luxury, vintage and more.", icon: PenTool },
  { href: "/studio/poster", title: "Poster & Design", text: "Posters, thumbnails, Instagram posts, banners and ads with preset canvas sizes.", icon: LayoutTemplate },
  { href: "/studio/product", title: "Product Photography", text: "Turn product shots into studio, lifestyle and e-commerce images.", icon: Package },
  { href: "/studio/creations", title: "My Creations", text: "Search, favorite, download, reopen and manage everything you have made.", icon: FolderOpen },
];

export function ToolsGrid({ id = "tools" }: { id?: string }) {
  return (
    <section id={id} className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-28">
      <motion.div {...fadeUp}>
        <SectionTitle eyebrow="AI tools" title="One studio, every creative task" subtitle="Each tool is a focused workspace. Jump in from here or from the sidebar once you are inside." />
      </motion.div>
      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {TOOLS.map((t, i) => (
          <motion.div key={t.href} {...fadeUp} transition={{ ...fadeUp.transition, delay: i * 0.04 }}>
            <Link href={t.href} className="group flex h-full flex-col rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-white/20 hover:bg-zinc-900">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/[0.06] text-amber-300">
                <t.icon className="h-5 w-5" />
              </span>
              <h3 className="mt-5 font-medium text-zinc-100">{t.title}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-zinc-500">{t.text}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-xs text-zinc-400 transition group-hover:text-amber-200">
                Open tool <ArrowRight className="h-3 w-3" />
              </span>
            </Link>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

export function HowItWorks() {
  const steps = [
    { icon: Brush, title: "Describe or upload", text: "Write what you want in plain language, or drop in a photograph and tell the studio what to change." },
    { icon: Zap, title: "We understand and route", text: "The prompt interpreter identifies the task, style and what to preserve, then sends it to the right model pipeline." },
    { icon: Download, title: "Refine and export", text: "Compare with the original, regenerate variations, paint a mask, then download or keep it in your library." },
  ];
  return (
    <section className="border-y border-white/[0.06] bg-zinc-950/60">
      <div className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-28">
        <motion.div {...fadeUp}>
          <SectionTitle eyebrow="How it works" title="From idea to finished image in three steps" />
        </motion.div>
        <div className="mt-14 grid gap-6 md:grid-cols-3">
          {steps.map((s, i) => (
            <motion.div key={s.title} {...fadeUp} transition={{ ...fadeUp.transition, delay: i * 0.1 }} className="relative rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-7">
              <span className="text-xs font-semibold tabular-nums text-amber-300/80">0{i + 1}</span>
              <span className="mt-4 grid h-11 w-11 place-items-center rounded-xl bg-white/[0.06] text-zinc-100">
                <s.icon className="h-5 w-5" />
              </span>
              <h3 className="mt-5 text-lg font-medium text-zinc-100">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">{s.text}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Features() {
  const items: { icon: typeof Sparkles; title: string; text: string }[] = [
    { icon: Wand2, title: "Natural-language editing", text: "“Replace the background with a beach at sunset while keeping the person unchanged.” It just works." },
    { icon: GitCompare, title: "Before & after", text: "Drag the divider to compare the original with every result before you commit." },
    { icon: Brush, title: "Mask-based inpainting", text: "Paint the area you want changed, then describe what should appear there." },
    { icon: Layers, title: "Variations on demand", text: "Generate up to four variations per request and regenerate with one click." },
    { icon: Sparkles, title: "Prompt intelligence", text: "Task, style, subject preservation and output are inferred automatically and shown to you." },
    { icon: FolderOpen, title: "Library & downloads", text: "Search and favorite your work, reopen any image for editing, and download PNG files." },
  ];
  return (
    <section className="mx-auto max-w-7xl px-5 py-20 lg:px-8 lg:py-28">
      <motion.div {...fadeUp}>
        <SectionTitle eyebrow="Features" title="Built like a professional creative tool" subtitle="Precise controls, honest status for every model, and a workflow that stays out of your way." />
      </motion.div>
      <div className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.06] sm:grid-cols-2 lg:grid-cols-3">
        {items.map((f) => (
          <div key={f.title} className="bg-zinc-950 p-7 transition-colors hover:bg-zinc-900/70">
            <f.icon className="h-5 w-5 text-amber-300" />
            <h3 className="mt-4 font-medium text-zinc-100">{f.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-zinc-500">{f.text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function FinalCTA() {
  return (
    <section className="mx-auto max-w-7xl px-5 pb-24 lg:px-8">
      <motion.div {...fadeUp} className="relative overflow-hidden rounded-3xl border border-white/[0.08] bg-zinc-900/60 px-6 py-16 text-center sm:px-16">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(251,191,36,0.08),transparent_70%)]" />
        <div className="relative">
          <h2 className="mx-auto max-w-2xl text-3xl font-semibold tracking-tight text-zinc-50 sm:text-4xl">Start your next image in seconds.</h2>
          <p className="mx-auto mt-4 max-w-xl text-zinc-400">Open the studio, describe an idea or drop in a photograph. No setup needed to explore the workspace.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <LinkButton href="/studio/create" variant="primary" size="lg">
              <Sparkles className="h-4 w-4" /> Get Started
            </LinkButton>
            <LinkButton href="/explore" variant="secondary" size="lg">
              Explore gallery
            </LinkButton>
          </div>
        </div>
      </motion.div>
    </section>
  );
}

export function PageHero({ eyebrow, title, subtitle, children }: { eyebrow: string; title: string; subtitle: string; children?: ReactNode }) {
  return (
    <section className="relative overflow-hidden">
      <div className="pointer-events-none absolute inset-x-0 -top-24 h-[360px] bg-[radial-gradient(ellipse_at_top,rgba(251,191,36,0.08),transparent_60%)]" />
      <div className="relative mx-auto max-w-7xl px-5 pb-10 pt-16 text-center lg:px-8 lg:pt-20">
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-amber-300/90">{eyebrow}</p>
        <h1 className="mx-auto mt-4 max-w-3xl text-4xl font-semibold tracking-tight text-zinc-50 sm:text-5xl">{title}</h1>
        <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-zinc-400">{subtitle}</p>
        {children}
      </div>
    </section>
  );
}

export { ImageUploader };
