// Prompt intelligence: turns natural-language instructions into a task, style,
// preservation policy, output description and an enhanced model prompt.
// Pure module: safe to import from both client and server.

import { POSTER_FORMATS, type AspectRatio } from "./studio-modes";

export interface StylePreset {
  id: string;
  label: string;
  descriptor: string;
  sample?: string;
}

export const STYLE_PRESETS: StylePreset[] = [
  { id: "none", label: "No style", descriptor: "" },
  {
    id: "ghibli",
    label: "Ghibli-inspired",
    descriptor:
      "whimsical hand-painted Japanese animation-inspired illustration, soft pastel palette, lush painterly environments, warm glowing light, expressive details, dreamy atmosphere (original artwork, not a copy of any film)",
    sample: "/samples/ghibli-landscape.jpg",
  },
  {
    id: "retro-90s",
    label: "1990s retro photo",
    descriptor: "1990s film photograph, warm faded colors, subtle film grain, soft focus, light leaks, disposable camera look",
    sample: "/samples/retro-90s.jpg",
  },
  {
    id: "cinematic",
    label: "Cinematic",
    descriptor: "cinematic photograph, dramatic lighting, shallow depth of field, color graded like a film still",
    sample: "/samples/cinematic-portrait.jpg",
  },
  { id: "anime", label: "Anime", descriptor: "modern anime style, clean linework, vibrant cel shading" },
  { id: "oil-painting", label: "Oil painting", descriptor: "classical oil painting, visible brush texture, rich pigments" },
  { id: "watercolor", label: "Watercolor", descriptor: "delicate watercolor painting, soft bleeding edges, paper texture" },
  { id: "cyberpunk", label: "Cyberpunk", descriptor: "cyberpunk aesthetic, neon accents, rain-soaked reflections" },
  { id: "photoreal", label: "Photorealistic", descriptor: "photorealistic, natural skin texture, true-to-life lighting, high detail" },
  { id: "pop-art", label: "Pop art", descriptor: "bold pop art style, halftone dots, flat saturated colors" },
];

const STYLE_RULES: [RegExp, string][] = [
  [/ghibli|hand[- ]painted|whimsical|animated fantasy/i, "ghibli"],
  [/\b90s\b|1990s|nineties|retro (photo|film)/i, "retro-90s"],
  [/cinematic|film still|movie still/i, "cinematic"],
  [/\banime\b|manga/i, "anime"],
  [/oil paint/i, "oil-painting"],
  [/watercolou?r/i, "watercolor"],
  [/cyberpunk/i, "cyberpunk"],
  [/photo-?realistic|photoreal/i, "photoreal"],
  [/pop art|comic book/i, "pop-art"],
];

export type Route = "generate" | "edit" | "inpaint" | "background-remove" | "background-replace" | "upscale";

export const ROUTE_LABELS: Record<Route, string> = {
  generate: "Text-to-image",
  edit: "Image editing",
  inpaint: "Inpainting (masked)",
  "background-remove": "Background removal",
  "background-replace": "Background replacement",
  upscale: "Upscaling",
};

export interface Interpretation {
  task: string;
  route: Route;
  styleId: string | null;
  styleLabel: string | null;
  input: "text" | "image" | "image+mask";
  preserveSubject: boolean;
  output: string;
  enhancedPrompt: string;
  summary: string;
}

export function detectStyle(text: string): string | null {
  for (const [pattern, id] of STYLE_RULES) {
    if (pattern.test(text)) return id;
  }
  return null;
}

export function interpretPrompt(
  text: string,
  opts: { hasImage: boolean; hasMask?: boolean; forcedStyle?: string; forcedRoute?: Route },
): Interpretation {
  const t = text.toLowerCase();
  const hasMask = Boolean(opts.hasMask);

  const requestedStyle = opts.forcedStyle && opts.forcedStyle !== "none" ? opts.forcedStyle : null;
  const styleId = requestedStyle ?? detectStyle(t);
  const preset = styleId ? STYLE_PRESETS.find((s) => s.id === styleId) ?? null : null;

  let route: Route;
  if (opts.forcedRoute) {
    route = opts.forcedRoute;
  } else if (!opts.hasImage) {
    route = "generate";
  } else if (/upscale|super[- ]?resolution|4x|enhance (the )?resolution/.test(t)) {
    route = "upscale";
  } else if (/background/.test(t) && /(remove|transparent|cut ?out|isolate|delete|erase)/.test(t)) {
    route = "background-remove";
  } else if (/background/.test(t) && !/(blur|bokeh)/.test(t)) {
    route = "background-replace";
  } else if (hasMask) {
    route = "inpaint";
  } else {
    route = "edit";
  }

  const isGenerate = route === "generate";
  const preserveSubject = opts.hasImage && !isGenerate;
  const input: Interpretation["input"] = !opts.hasImage ? "text" : hasMask ? "image+mask" : "image";
  const output = isGenerate ? "New image" : route === "upscale" ? "Upscaled image" : "Edited image";

  const cleaned = text.trim().replace(/[.!?]+$/, "");
  const parts: string[] = [`${cleaned}.`];
  if (route === "edit" && preserveSubject) {
    parts.push("Preserve the original subject's identity, pose, proportions and composition.");
  }
  if (route === "inpaint") {
    parts.push("Edit only the masked area and blend it seamlessly with the surrounding lighting, texture and perspective; leave everything else unchanged.");
  }
  if (route === "background-remove") {
    parts.push("Remove the background completely and place the main subject on a plain, solid white background; keep the subject's edges, pose and details exactly unchanged.");
  }
  if (route === "background-replace") {
    parts.push("Keep the foreground subject exactly as it is; replace only the background, matching the subject's lighting and perspective.");
  }
  if (route === "upscale") {
    parts.push("Produce a sharper, higher-detail version of the same image with the same content.");
  }
  if (preset && preset.descriptor) parts.push(`Style: ${preset.descriptor}.`);
  if (isGenerate) parts.push("High quality, well composed, professional.");

  const summary = [ROUTE_LABELS[route], preset?.label, preserveSubject ? "subject preserved" : null]
    .filter(Boolean)
    .join(" · ");

  return {
    task: ROUTE_LABELS[route],
    route,
    styleId: preset?.id ?? null,
    styleLabel: preset?.label ?? null,
    input,
    preserveSubject,
    output,
    enhancedPrompt: parts.join(" "),
    summary,
  };
}

export type Brief = Record<string, string>;

export function buildLogoPrompt(brief: Brief, style: string): string {
  const name = brief.name || "the brand";
  const industry = brief.industry || "general business";
  const description = brief.description ? `${brief.description}.` : "";
  const colors = brief.colors || "a harmonious, professional palette";
  const icon = brief.icon !== "No";
  return [
    `Professional ${style.toLowerCase()} logo design for "${name}", a ${industry} company.`,
    description,
    `Color palette: ${colors}.`,
    icon ? "Include one simple, memorable symbolic icon." : "Focus on a refined, wordmark-style composition.",
    "Clean vector-style shapes, balanced negative space, flat design, plain solid background, no mockup, no photograph, no 3D effects, high contrast, suitable for scaling.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function buildPosterPrompt(brief: Brief, format: string, aspect: AspectRatio): string {
  const formatLabel = POSTER_FORMATS.find((f) => f.label === format)?.label ?? POSTER_FORMATS[0].label;
  return [
    `Professional ${formatLabel} design (${aspect} composition).`,
    brief.headline ? `Headline concept: ${brief.headline}.` : "",
    brief.brand ? `Brand or event: ${brief.brand}.` : "",
    brief.message ? `Supporting message: ${brief.message}.` : "",
    `Visual style: ${brief.style || "bold modern"}.`,
    "Strong focal point, clear visual hierarchy, generous typography space, high-end graphic design. Keep any text minimal, large and correctly spelled.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function buildProductPrompt(brief: Brief): string {
  return [
    `Professional e-commerce product photograph of ${brief.product || "the product"}.`,
    `Background: ${brief.background || "clean studio white"}.`,
    `Lighting: ${brief.lighting || "soft studio softbox"}.`,
    "Keep the product's shape, colors, labels and materials exactly as in the original.",
    "Sharp focus, realistic reflections and shadows, premium commercial look.",
    brief.extra ? `${brief.extra}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
