import { ASPECT_RATIOS, QUALITIES, type AspectRatio, type Quality } from "./studio-modes";
import { sanitizeUpstreamError, validateImageUpload } from "./security";

export class AppError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = "AppError";
    this.status = status;
  }
}

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_JSON_BYTES = 256 * 1024;
export const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export interface ImageUpload {
  bytes: Buffer;
  mime: string;
  name: string;
  width?: number;
  height?: number;
}

export interface GenSettings {
  aspect: AspectRatio;
  quality: Quality;
  count: number;
  model?: string;
  negativePrompt?: string;
  style?: string;
}

export function jsonError(err: unknown): Response {
  if (err instanceof AppError) {
    return Response.json({ error: err.message }, { status: err.status });
  }
  console.error(err);
  return Response.json({ error: "Unexpected server error." }, { status: 500 });
}

function sanitizeMessage(message: string): string {
  try {
    return sanitizeUpstreamError(message);
  } catch {
    return "Request failed.";
  }
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BYTES) {
    throw new AppError("Request body is too large.", 413);
  }
  const text = await req.text().catch(() => {
    throw new AppError("Request body must be valid JSON.", 400);
  });
  if (Buffer.byteLength(text, "utf8") > MAX_JSON_BYTES) {
    throw new AppError("Request body is too large.", 413);
  }
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new AppError("Request body must be valid JSON.", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AppError("Request body must be a JSON object.", 400);
  }
  return body as Record<string, unknown>;
}

export async function readForm(req: Request): Promise<FormData> {
  try {
    return await req.formData();
  } catch {
    throw new AppError("Request must be multipart/form-data.", 400);
  }
}

export function readText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

export async function readUpload(
  value: FormDataEntryValue | null | undefined,
  label: string,
  required = true,
): Promise<ImageUpload | undefined> {
  if (!value || typeof value === "string") {
    if (required) throw new AppError(`${label} is required as a multipart file upload.`, 400);
    return undefined;
  }
  if (!ALLOWED_IMAGE_TYPES[value.type]) {
    throw new AppError(`${label} must be a PNG, JPEG or WebP image.`, 415);
  }
  if (value.size === 0) throw new AppError(`${label} is empty.`, 400);
  if (value.size > MAX_UPLOAD_BYTES) throw new AppError(`${label} exceeds the 10 MB limit.`, 413);
  const bytes = Buffer.from(await value.arrayBuffer());
  const validated = validateImageUpload(bytes, value.type, label);
  return {
    bytes: validated.bytes,
    mime: validated.mime,
    name: value.name || `image.${ALLOWED_IMAGE_TYPES[validated.mime] ?? "png"}`,
    width: validated.width,
    height: validated.height,
  };
}

export function parseSettings(body: Record<string, unknown>): GenSettings {
  const aspectRaw = typeof body.aspectRatio === "string" ? body.aspectRatio : "1:1";
  const aspect = (ASPECT_RATIOS as readonly string[]).includes(aspectRaw) ? (aspectRaw as AspectRatio) : "1:1";
  const qualityRaw = typeof body.quality === "string" ? body.quality : "medium";
  const quality = (QUALITIES as readonly string[]).includes(qualityRaw) ? (qualityRaw as Quality) : "medium";
  const countNum = Number(body.count ?? 1);
  const count = Number.isFinite(countNum) ? Math.min(4, Math.max(1, Math.round(countNum))) : 1;
  const model = readText(body.model, 80);
  const style = readText(body.style, 40);
  return {
    aspect,
    quality,
    count,
    model: model && model !== "auto" ? model : undefined,
    negativePrompt: readText(body.negativePrompt, 1000),
    style: style && style !== "none" ? style : undefined,
  };
}

export function safeErrorMessage(err: unknown, fallback = "Request failed."): string {
  if (err instanceof AppError) return sanitizeMessage(err.message) || fallback;
  if (err instanceof Error) return sanitizeMessage(err.message) || fallback;
  return fallback;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
