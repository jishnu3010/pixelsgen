/**
 * Request pipelines: validate input, interpret the prompt, route to a model
 * capability and enqueue the job. Used by the API route handlers.
 */

import { AppError, parseSettings, readText, readUpload, type GenSettings, type ImageUpload } from "./http";
import { resolveModel, type ModelCategory } from "./models";
import { startPlan } from "./creations";
import {
  buildLogoPrompt,
  buildPosterPrompt,
  buildProductPrompt,
  interpretPrompt,
  STYLE_PRESETS,
  type Brief,
  type Route,
} from "./prompt";
import { POSTER_FORMATS, type AspectRatio } from "./studio-modes";

const ROUTE_CATEGORY: Record<Route, ModelCategory> = {
  generate: "text-to-image",
  edit: "image-to-image",
  inpaint: "inpainting",
  "background-remove": "background-removal",
  "background-replace": "image-to-image",
  upscale: "super-resolution",
};

const DEFAULT_PROMPTS: Partial<Record<Route, string>> = {
  "background-remove": "Remove the background and isolate the main subject",
  "background-replace": "Replace the background with a clean, natural, cinematic scene",
  upscale: "Enhance fine detail and sharpness",
};

const ALLOWED_BRIEF_KEYS = new Set([
  "name",
  "industry",
  "description",
  "colors",
  "style",
  "icon",
  "format",
  "headline",
  "brand",
  "message",
  "product",
  "background",
  "lighting",
  "extra",
]);

function parseBrief(value: unknown): Brief {
  let raw: unknown = value;
  if (typeof value === "string") {
    if (value.length > 4000) throw new AppError("Brief is too large.", 400);
    try {
      raw = JSON.parse(value);
    } catch {
      throw new AppError("Brief must be a JSON object.", 400);
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 20) throw new AppError("Brief contains too many fields.", 400);
  const brief: Brief = {};
  for (const [key, val] of entries) {
    if (!ALLOWED_BRIEF_KEYS.has(key)) continue;
    const text = readText(val, 600);
    if (text) brief[key] = text;
  }
  return brief;
}

function titleFrom(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 60 ? `${clean.slice(0, 57)}...` : clean || "Untitled";
}

export async function submitTextToImage(body: Record<string, unknown>, userId: string) {
  const prompt = readText(body.prompt, 2000);
  if (!prompt) throw new AppError("A prompt is required.", 400);
  const settings = parseSettings(body);
  const model = resolveModel("text-to-image", settings.model);
  const interpretation = interpretPrompt(prompt, { hasImage: false, forcedStyle: settings.style });

  return startPlan({
    userId,
    jobType: "generate",
    task: "generate",
    model,
    title: titleFrom(prompt),
    prompt: interpretation.enhancedPrompt,
    negativePrompt: settings.negativePrompt,
    mode: "generate",
    settings,
    interpretation,
  });
}

export async function submitImageEdit(form: FormData, userId: string, forced?: Route) {
  const fields = Object.fromEntries(form.entries()) as Record<string, unknown>;
  const image = await readUpload(form.get("image"), "Image");
  const mask = await readUpload(form.get("mask"), "Mask", false);
  if (!image) throw new AppError("Image is required.", 400);
  if (forced === "inpaint" && !mask) throw new AppError("Inpainting requires a mask image (PNG with transparent edit areas).", 400);

  const settings: GenSettings = parseSettings(fields);
  const task = readText(fields.task, 40);
  const rawPrompt = readText(fields.prompt, 2000);

  // Product photography: prompt is composed from the structured brief.
  if (task === "product") {
    const brief = parseBrief(fields.brief);
    const model = resolveModel("image-to-image", settings.model);
    const prompt = buildProductPrompt(brief);
    return startPlan({
      userId,
      jobType: "product",
      task: "product",
      model,
      title: titleFrom(brief.product ?? "Product photo"),
      prompt,
      negativePrompt: settings.negativePrompt,
      mode: "edit",
      settings,
      source: image,
      interpretation: null,
    });
  }

  const styleId = settings.style;
  const fallbackPrompt = styleId
    ? `Transform this photograph into ${STYLE_PRESETS.find((s) => s.id === styleId)?.label ?? "a stylized artwork"}`
    : "Improve the quality of this image while keeping the subject unchanged";
  const userPrompt = rawPrompt ?? (forced ? DEFAULT_PROMPTS[forced] : undefined) ?? fallbackPrompt;

  const interpretation = interpretPrompt(userPrompt, {
    hasImage: true,
    hasMask: Boolean(mask),
    forcedStyle: styleId,
    forcedRoute: forced,
  });
  const model = resolveModel(ROUTE_CATEGORY[interpretation.route], settings.model);

  // If a mask is present for background replace, treat as inpainting-capable edit.
  const taskName = interpretation.route === "background-replace" && mask ? "inpainting" : interpretation.route;

  return startPlan({
    userId,
    jobType: interpretation.route,
    task: taskName,
    model,
    title: titleFrom(userPrompt),
    prompt: interpretation.enhancedPrompt,
    negativePrompt: settings.negativePrompt,
    mode: "edit",
    settings,
    source: image,
    mask,
    interpretation,
  });
}

export async function submitLogo(body: Record<string, unknown>, userId: string) {
  const brief = parseBrief(body.brief);
  if (!brief.name) throw new AppError("Business name is required.", 400);
  const settings = parseSettings({ ...body, aspectRatio: "1:1" });
  const style = brief.style || "Modern";
  const extra = readText(body.prompt, 600);
  const prompt = [buildLogoPrompt(brief, style), extra ? `Additional direction: ${extra}.` : ""].filter(Boolean).join(" ");
  const model = resolveModel("text-to-image", settings.model);
  const interpretation = interpretPrompt(prompt, { hasImage: false });

  return startPlan({
    userId,
    jobType: "logo",
    task: "logo",
    model,
    title: `${brief.name} logo (${style})`,
    prompt,
    negativePrompt: settings.negativePrompt ?? "photograph, mockup, 3D render, blurry, cluttered, watermark",
    mode: "generate",
    settings,
    interpretation,
  });
}

export async function submitPoster(body: Record<string, unknown>, userId: string) {
  const brief = parseBrief(body.brief);
  if (!brief.headline && !brief.brand) throw new AppError("Provide a headline or brand/event name.", 400);
  const format = POSTER_FORMATS.find((f) => f.label === brief.format) ?? POSTER_FORMATS[0];
  const settings = parseSettings({ ...body, aspectRatio: format.aspect as AspectRatio });
  const extra = readText(body.prompt, 600);
  const prompt = [buildPosterPrompt(brief, format.label, format.aspect), extra ? `Additional direction: ${extra}.` : ""]
    .filter(Boolean)
    .join(" ");
  const model = resolveModel("text-to-image", settings.model);
  const interpretation = interpretPrompt(prompt, { hasImage: false });

  return startPlan({
    userId,
    jobType: "poster",
    task: "poster",
    model,
    title: `${format.label}: ${brief.headline || brief.brand}`,
    prompt,
    negativePrompt: settings.negativePrompt,
    mode: "generate",
    settings,
    interpretation,
  });
}
