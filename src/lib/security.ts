import { MAX_UPLOAD_BYTES, AppError } from "@/lib/http";

export const MAX_IMAGE_DIMENSION = 8192;
export const MAX_IMAGE_PIXELS = 40_000_000; // 40 MP
export const MAX_PROMPT_LENGTH = 1000;
const GENERIC_UPSTREAM_ERROR = "The image provider returned an error. Please try again.";

export interface ValidatedImage {
  bytes: Buffer;
  mime: string;
  width: number;
  height: number;
}

type SniffedMime = "image/png" | "image/jpeg" | "image/webp";

const ALLOWED_MIMES = new Set<string>(["image/png", "image/jpeg", "image/webp"]);

function sniffMime(bytes: Buffer): SniffedMime | null {
  if (bytes.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  // WebP: "RIFF" .... "WEBP"
  if (
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

function read24LE(bytes: Buffer, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function parsePngDimensions(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  if (bytes.readUInt32BE(8) < 13) return null;
  if (bytes.toString("ascii", 12, 16) !== "IHDR") return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function parseJpegDimensions(bytes: Buffer): { width: number; height: number } | null {
  let offset = 2; // after SOI (FF D8)
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) break;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue; // standalone
    if (offset + 2 > bytes.length) break;
    const segmentLength = bytes.readUInt16BE(offset);
    if (segmentLength < 2) break;
    const payload = offset + 2;
    const end = offset + segmentLength;
    if (end > bytes.length) break;
    const isSOF =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSOF) {
      if (payload + 5 > end) return null;
      const height = bytes.readUInt16BE(payload + 1);
      const width = bytes.readUInt16BE(payload + 3);
      return { width, height };
    }
    offset = end;
  }
  return null;
}

function parseWebpDimensions(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 25) return null;
  const chunk = bytes.toString("ascii", 12, 16);
  const payload = 20;
  if (chunk === "VP8 ") {
    // Lossy VP8 bitstream: 3-byte frame tag, 3-byte start code 9D 01 2A
    if (payload + 10 > bytes.length) return null;
    if (bytes[payload + 3] !== 0x9d || bytes[payload + 4] !== 0x01 || bytes[payload + 5] !== 0x2a) {
      return null;
    }
    return {
      width: bytes.readUInt16LE(payload + 6) & 0x3fff,
      height: bytes.readUInt16LE(payload + 8) & 0x3fff,
    };
  }
  if (chunk === "VP8L") {
    // Lossless VP8L: 0x2F signature followed by 32 bits of packed dimensions
    if (payload + 5 > bytes.length || bytes[payload] !== 0x2f) return null;
    const bits = bytes.readUInt32LE(payload + 1);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >>> 14) & 0x3fff) + 1,
    };
  }
  if (chunk === "VP8X") {
    // Extended WebP: 24-bit little-endian (width - 1) and (height - 1)
    if (payload + 10 > bytes.length) return null;
    return {
      width: read24LE(bytes, payload + 4) + 1,
      height: read24LE(bytes, payload + 7) + 1,
    };
  }
  return null;
}

/**
 * Sniffs image magic bytes (never trusting declaredMime), enforces the 10 MB /
 * 8192 px / 40 MP limits, and parses dimensions with pure TypeScript header parsing.
 */
export function validateImageUpload(
  bytes: Buffer,
  declaredMime: string,
  label: string,
): ValidatedImage {
  const name = label || "Image";
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    throw new AppError(`${name} is empty.`, 400);
  }
  if (bytes.length > MAX_UPLOAD_BYTES) {
    throw new AppError(`${name} exceeds the 10 MB limit.`, 413);
  }

  const declared = (typeof declaredMime === "string" ? declaredMime : "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (declared && declared !== "application/octet-stream" && !ALLOWED_MIMES.has(declared)) {
    throw new AppError(`${name} must be a PNG, JPEG or WebP image.`, 415);
  }

  const mime = sniffMime(bytes);
  if (!mime) {
    throw new AppError(`${name} must be a PNG, JPEG or WebP image.`, 415);
  }
  if (declared && declared !== "application/octet-stream" && declared !== mime) {
    throw new AppError(`${name} content does not match its declared MIME type.`, 415);
  }

  const dims =
    mime === "image/png"
      ? parsePngDimensions(bytes)
      : mime === "image/jpeg"
        ? parseJpegDimensions(bytes)
        : parseWebpDimensions(bytes);

  if (!dims || !Number.isFinite(dims.width) || !Number.isFinite(dims.height) || dims.width <= 0 || dims.height <= 0) {
    throw new AppError(`${name} has invalid or unsupported image headers.`, 415);
  }
  if (dims.width > MAX_IMAGE_DIMENSION || dims.height > MAX_IMAGE_DIMENSION) {
    throw new AppError(`${name} must be at most ${MAX_IMAGE_DIMENSION} pixels on each side.`, 413);
  }
  if (dims.width * dims.height > MAX_IMAGE_PIXELS) {
    throw new AppError(`${name} must be at most 40 megapixels.`, 413);
  }

  return { bytes, mime, width: dims.width, height: dims.height };
}

/** Redacts credentials, URLs, absolute paths and stack traces before surfacing upstream errors. */
export function sanitizeUpstreamError(msg: string): string {
  let clean = typeof msg === "string" ? msg.slice(0, 1000) : "";
  clean = clean
    .replace(/\b(?:Bearer|Authorization\s*[:=])\s+[A-Za-z0-9._~+/=-]+/gi, "[redacted]")
    .replace(/\b(?:sk|rk|hf|gh[pousr]|xox[baprs]|AKIA|AIza)[-_][A-Za-z0-9_-]{8,}\b/gi, "[redacted]")
    .replace(/\b(?:https?|wss?):\/\/[^\s<>"'`]+/gi, "[redacted]")
    .replace(/\bwww\.[^\s<>"'`]+/gi, "[redacted]")
    .replace(/\b[A-Za-z]:[\\/][^\s<>"'`]+/g, "[redacted]")
    .replace(/\\\\[^\s<>"'`]+/g, "[redacted]")
    .replace(/(^|[\s<>"'`(=:,])\/[A-Za-z0-9._~!$&'()*+,;=:@\\/-]+/g, "$1[redacted]")
    .replace(/^\s*(?:at\s+.*|File\s+".*"[,\s].*)$/gm, "")
    .replace(/\s+at\s+[\w.$]+\s*\([^)]*\)/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

  const withoutRedactions = clean.replace(/\[redacted\]/gi, "").trim();
  if (!/[A-Za-z0-9]/.test(withoutRedactions)) return GENERIC_UPSTREAM_ERROR;
  return clean || GENERIC_UPSTREAM_ERROR;
}

export interface SafeTextOptions {
  label?: string;
  max?: number;
  min?: number;
  required?: boolean;
}

/** Validates user-provided text (prompts, titles, etc.) with length caps and no control characters. */
export function assertSafeText(
  value: unknown,
  opts: SafeTextOptions = {},
): string | undefined {
  const { label = "Text", max = MAX_PROMPT_LENGTH, min = 1, required = false } = opts;
  if (typeof value !== "string") {
    if (required) throw new AppError(`${label} is required.`, 400);
    return undefined;
  }
  const text = value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  if (!text) {
    if (required) throw new AppError(`${label} is required.`, 400);
    return undefined;
  }
  if (text.length < min) throw new AppError(`${label} must be at least ${min} characters.`, 400);
  if (text.length > max) throw new AppError(`${label} must be at most ${max} characters.`, 400);
  return text;
}
