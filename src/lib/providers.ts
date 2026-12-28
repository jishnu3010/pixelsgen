import { AppError } from "./http";
import { sanitizeUpstreamError } from "./security";
import { outputSize, type AspectRatio } from "./studio-modes";
import type { ModelStatus } from "./models";

/**
 * Inference provider adapter layer.
 * - openai-images: existing OpenAI Images adapter (opt-in)
 * - http-worker: POST ${INFERENCE_URL}/infer
 * - hf-zerogpu: POST ${HF_SPACE_URL}/call/infer (Gradio)
 */

export interface GeneratedImage {
  bytes: Buffer;
  mime: string;
}

export type InferenceOperation =
  | "text-to-image"
  | "image-to-image"
  | "inpaint"
  | "background-remove"
  | "upscale"
  | "restore"
  | "face-enhance";

const DEFAULT_TIMEOUT_MS = Number(process.env.INFERENCE_TIMEOUT_MS ?? 240_000);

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

function timeoutSignal(ms = DEFAULT_TIMEOUT_MS): AbortSignal {
  return AbortSignal.timeout(ms);
}

function safeProviderError(status: number, detail: string): AppError {
  const sanitized = sanitizeUpstreamError(detail).slice(0, 220) || "Image provider request failed.";
  const httpStatus = status === 429 ? 429 : status >= 400 && status < 500 ? 502 : 502;
  return new AppError(`Image provider error: ${sanitized}`, httpStatus);
}

async function callOpenAI(path: string, init: RequestInit): Promise<{ data?: { b64_json?: string }[] }> {
  const res = await fetch(`https://api.openai.com/v1${path}`, {
    ...init,
    signal: init.signal ?? timeoutSignal(),
    headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${apiKey()}` },
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 500);
    throw safeProviderError(res.status, detail);
  }
  return res.json();
}

function toImages(payload: { data?: { b64_json?: string }[] }): GeneratedImage[] {
  const images = (payload.data ?? [])
    .filter((d) => Boolean(d.b64_json))
    .map((d) => ({ bytes: Buffer.from(d.b64_json as string, "base64"), mime: "image/png" }))
    .filter((img) => img.bytes.length > 0);
  if (images.length === 0) throw new AppError("The image provider returned no images.", 502);
  return images;
}

async function generateOpenAI(opts: {
  prompt: string;
  size: string;
  quality: string;
  n: number;
  signal?: AbortSignal;
}): Promise<GeneratedImage[]> {
  const payload = await callOpenAI("/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: opts.signal,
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

async function editOpenAI(opts: {
  image: { bytes: Buffer; mime: string; name: string };
  mask?: { bytes: Buffer; name: string };
  prompt: string;
  size: string;
  quality: string;
  n: number;
  signal?: AbortSignal;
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
  const payload = await callOpenAI("/images/edits", { method: "POST", body: form, signal: opts.signal });
  return toImages(payload);
}

function parseSize(size: string): { width: number; height: number } {
  const m = /^(\d+)x(\d+)$/.exec(size);
  if (!m) return { width: 1024, height: 1024 };
  return { width: Number(m[1]), height: Number(m[2]) };
}

function parseImageValue(value: unknown): GeneratedImage | null {
  if (typeof value === "string") {
    const s = value.trim();
    if (!s) return null;
    // data URL or raw base64
    const dataUrl = /^data:([^;]+);base64,(.+)$/i.exec(s);
    if (dataUrl) {
      return { mime: dataUrl[1] || "image/png", bytes: Buffer.from(dataUrl[2], "base64") };
    }
    // maybe a URL - not supported as bytes here
    if (/^https?:\/\//i.test(s)) return null;
    return { mime: "image/png", bytes: Buffer.from(s, "base64") };
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const b64 = (obj.base64 ?? obj.b64_json ?? obj.image ?? obj.data) as unknown;
    const mime = typeof obj.mime === "string" ? obj.mime : typeof obj.mimeType === "string" ? obj.mimeType : "image/png";
    if (typeof b64 === "string") {
      const parsed = parseImageValue(b64);
      if (parsed) return { ...parsed, mime: parsed.mime || mime };
    }
    // Gradio file object {url, path,...} cannot be safely fetched here without allowlist; ignore.
  }
  return null;
}

function parseImagesFromPayload(payload: unknown): GeneratedImage[] {
  const out: GeneratedImage[] = [];
  const push = (v: unknown) => {
    const img = parseImageValue(v);
    if (img && img.bytes.length > 0) out.push(img);
  };

  if (Array.isArray(payload)) {
    for (const item of payload) push(item);
    return out;
  }
  if (!payload || typeof payload !== "object") return out;
  const obj = payload as Record<string, unknown>;

  if (Array.isArray(obj.images)) {
    for (const item of obj.images) push(item);
  }
  if (Array.isArray(obj.data)) {
    for (const item of obj.data) {
      // Gradio may wrap as [ {image:...} ] or ["base64"] or [{url:...}]
      if (item && typeof item === "object" && "image" in (item as Record<string, unknown>)) {
        push((item as Record<string, unknown>).image);
      } else {
        push(item);
      }
    }
  }
  if (typeof obj.image === "string") push(obj.image);
  return out;
}

async function runHttpWorker(opts: {
  operation: InferenceOperation;
  prompt: string;
  negativePrompt?: string;
  image?: { bytes: Buffer; mime: string };
  mask?: { bytes: Buffer; mime: string };
  size: string;
  steps?: number;
  seed?: number;
  signal?: AbortSignal;
}): Promise<GeneratedImage[]> {
  const base = process.env.INFERENCE_URL;
  if (!base) throw new AppError("INFERENCE_URL is not configured on the server.", 503);
  const { width, height } = parseSize(opts.size);
  const res = await fetch(`${base.replace(/\/$/, "")}/infer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: opts.signal ?? timeoutSignal(),
    body: JSON.stringify({
      operation: opts.operation,
      prompt: opts.prompt,
      negativePrompt: opts.negativePrompt,
      image: opts.image ? opts.image.bytes.toString("base64") : undefined,
      imageMime: opts.image?.mime,
      mask: opts.mask ? opts.mask.bytes.toString("base64") : undefined,
      width,
      height,
      steps: opts.steps,
      seed: opts.seed,
    }),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 500);
    throw safeProviderError(res.status, detail);
  }
  const payload = await res.json().catch(() => null);
  const images = parseImagesFromPayload(payload);
  if (images.length === 0) throw new AppError("Inference worker returned no images.", 502);
  return images;
}

async function runHfZeroGpu(opts: {
  operation: InferenceOperation;
  prompt: string;
  negativePrompt?: string;
  image?: { bytes: Buffer; mime: string };
  mask?: { bytes: Buffer; mime: string };
  size: string;
  steps?: number;
  seed?: number;
  signal?: AbortSignal;
}): Promise<GeneratedImage[]> {
  const space = process.env.HF_SPACE_URL;
  if (!space) throw new AppError("HF_SPACE_URL is not configured on the server.", 503);
  const { width, height } = parseSize(opts.size);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.HF_TOKEN) headers.Authorization = `Bearer ${process.env.HF_TOKEN}`;
  const endpoint = `${space.replace(/\/$/, "")}/call/infer`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    signal: opts.signal ?? timeoutSignal(),
    body: JSON.stringify({
      data: [
        {
          operation: opts.operation,
          prompt: opts.prompt,
          negative_prompt: opts.negativePrompt ?? null,
          image_b64: opts.image ? opts.image.bytes.toString("base64") : null,
          mask_b64: opts.mask ? opts.mask.bytes.toString("base64") : null,
          width,
          height,
          steps: opts.steps ?? null,
          seed: opts.seed ?? null,
        },
      ],
    }),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 500);
    throw safeProviderError(res.status, detail);
  }
  const payload = await res.json().catch(() => null);
  // Gradio /call can return {event_id} for async; handle direct data payloads.
  if (payload && typeof payload === "object" && "event_id" in (payload as Record<string, unknown>)) {
    // Try to fetch the result from the event stream endpoint.
    const eventId = (payload as Record<string, unknown>).event_id;
    if (typeof eventId === "string" && eventId) {
      const streamRes = await fetch(`${endpoint}/${encodeURIComponent(eventId)}`, {
        headers,
        signal: opts.signal ?? timeoutSignal(),
      });
      if (streamRes.ok) {
        const text = await streamRes.text().catch(() => "");
        // Parse simple SSE: look for lines starting with data:
        const lines = text.split(/\r?\n/);
        for (let i = lines.length - 1; i >= 0; i--) {
          const line = lines[i];
          if (line.startsWith("data:")) {
            const dataStr = line.slice(5).trim();
            if (!dataStr || dataStr === "null") continue;
            try {
              const dataPayload = JSON.parse(dataStr);
              const images = parseImagesFromPayload(Array.isArray(dataPayload) ? { data: dataPayload } : dataPayload);
              if (images.length > 0) return images;
            } catch {
              // ignore parse error
            }
          }
        }
      }
    }
    throw new AppError("Hugging Face Space returned an async event that could not be resolved.", 502);
  }
  const images = parseImagesFromPayload(payload);
  if (images.length === 0) throw new AppError("Hugging Face Space returned no images.", 502);
  return images;
}

export async function runInference(opts: {
  operation: InferenceOperation;
  model: ModelStatus;
  prompt: string;
  negativePrompt?: string;
  image?: { bytes: Buffer; mime: string };
  mask?: { bytes: Buffer; mime: string };
  size: string;
  steps?: number;
  seed?: number;
  signal?: AbortSignal;
}): Promise<GeneratedImage[]> {
  const signal = opts.signal ?? timeoutSignal();
  switch (opts.model.adapter) {
    case "openai-images": {
      if (opts.operation === "text-to-image") {
        return generateOpenAI({ prompt: opts.prompt, size: opts.size, quality: "medium", n: 1, signal });
      }
      if (!opts.image) throw new AppError("Source image is required for this operation.", 400);
      return editOpenAI({
        image: { bytes: opts.image.bytes, mime: opts.image.mime, name: "image.png" },
        mask: opts.mask ? { bytes: opts.mask.bytes, name: "mask.png" } : undefined,
        prompt: opts.prompt,
        size: opts.size,
        quality: "medium",
        n: 1,
        signal,
      });
    }
    case "http-worker":
      return runHttpWorker({ ...opts, signal });
    case "hf-zerogpu":
      return runHfZeroGpu({ ...opts, signal });
    default:
      throw new AppError(`Model adapter "${String(opts.model.adapter)}" is not supported.`, 503);
  }
}

// Backward-compatible exports used by older code paths.
export async function generateImages(opts: {
  prompt: string;
  size: string;
  quality: string;
  n: number;
}): Promise<GeneratedImage[]> {
  const model = { adapter: "openai-images" } as unknown as ModelStatus;
  // respect n by looping if needed
  const out: GeneratedImage[] = [];
  for (let i = 0; i < Math.max(1, opts.n); i++) {
    const images = await generateOpenAI({ prompt: opts.prompt, size: opts.size, quality: opts.quality, n: 1 });
    out.push(...images);
  }
  return out;
}

export async function editImages(opts: {
  image: { bytes: Buffer; mime: string; name: string };
  mask?: { bytes: Buffer; name: string };
  prompt: string;
  size: string;
  quality: string;
  n: number;
}): Promise<GeneratedImage[]> {
  const out: GeneratedImage[] = [];
  for (let i = 0; i < Math.max(1, opts.n); i++) {
    const images = await editOpenAI({ ...opts, n: 1 });
    out.push(...images);
  }
  return out;
}
