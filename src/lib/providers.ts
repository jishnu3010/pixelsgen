import { AppError } from "./http";
import { outputSize, type AspectRatio } from "./studio-modes";

/**
 * Cloud image provider adapter (OpenAI Images API, GPT Image family).
 * Requires OPENAI_API_KEY. Without it every call fails with HTTP 503 instead of faking output.
 */

export interface GeneratedImage {
  bytes: Buffer;
  mime: string;
}

export function isOpenAIConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}

function apiKey(): string {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new AppError("OPENAI_API_KEY is not configured on the server.", 503);
  return key;
}

function imageModel(): string {
  return process.env.OPENAI_IMAGE_MODEL || "gpt-image-1";
}

export function sizeForAspect(aspect: AspectRatio) {
  return outputSize(aspect);
}

async function callOpenAI(path: string, init: RequestInit): Promise<{ data?: { b64_json?: string }[] }> {
  const res = await fetch(`https://api.openai.com/v1${path}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${apiKey()}` },
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    const status = res.status === 429 ? 429 : 502;
    throw new AppError(`Image provider error (${res.status}): ${detail}`, status);
  }
  return res.json();
}

function toImages(payload: { data?: { b64_json?: string }[] }): GeneratedImage[] {
  return (payload.data ?? [])
    .filter((d) => Boolean(d.b64_json))
    .map((d) => ({ bytes: Buffer.from(d.b64_json as string, "base64"), mime: "image/png" }));
}

export async function generateImages(opts: {
  prompt: string;
  size: string;
  quality: string;
  n: number;
}): Promise<GeneratedImage[]> {
  const payload = await callOpenAI("/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: imageModel(),
      prompt: opts.prompt,
      size: opts.size,
      quality: opts.quality,
      n: opts.n,
    }),
  });
  return toImages(payload);
}

export async function editImages(opts: {
  image: { bytes: Buffer; mime: string; name: string };
  mask?: { bytes: Buffer; name: string };
  prompt: string;
  size: string;
  quality: string;
  n: number;
}): Promise<GeneratedImage[]> {
  const form = new FormData();
  form.append("model", imageModel());
  form.append("prompt", opts.prompt);
  form.append("size", opts.size);
  form.append("quality", opts.quality);
  form.append("n", String(opts.n));
  form.append("image", new Blob([new Uint8Array(opts.image.bytes)], { type: opts.image.mime }), opts.image.name);
  if (opts.mask) {
    form.append("mask", new Blob([new Uint8Array(opts.mask.bytes)], { type: "image/png" }), opts.mask.name);
  }
  const payload = await callOpenAI("/images/edits", { method: "POST", body: form });
  return toImages(payload);
}
