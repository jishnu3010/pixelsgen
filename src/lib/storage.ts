import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { BlobNotFoundError, del, head, list, put } from "@vercel/blob";

export type StorageDriver = "local" | "blob";

const STORAGE_ROOT = path.join(/* turbopackIgnore: true */ process.cwd(), "storage");
const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

export function getStorageDriver(): StorageDriver {
  return process.env.BLOB_READ_WRITE_TOKEN ? "blob" : "local";
}

function sanitizeKey(key: string): string {
  const normalized = key.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.includes("..") || !KEY_RE.test(normalized)) {
    throw new Error(`Invalid storage key: ${key}`);
  }
  const parts = normalized.split("/").filter(Boolean);
  if (parts.some((p) => p === "." || p === "..")) {
    throw new Error(`Invalid storage key: ${key}`);
  }
  return parts.join("/");
}

function localPath(key: string): string {
  const safe = sanitizeKey(key);
  const full = path.resolve(STORAGE_ROOT, ...safe.split("/"));
  const root = path.resolve(STORAGE_ROOT) + path.sep;
  if (!full.startsWith(root)) throw new Error("Storage key resolves outside storage root.");
  return full;
}

function blobToken(): string {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) throw new Error("BLOB_READ_WRITE_TOKEN is not configured.");
  return token;
}

/** `@vercel/blob` reports missing keys as "The requested blob does not exist" (or BlobNotFoundError). */
export function isBlobNotFound(err: unknown): boolean {
  return err instanceof BlobNotFoundError || (err instanceof Error && /404|not found|does not exist/i.test(err.message));
}

/** Stores an object in the active driver and returns its key (and public URL on blob). */
export async function putObject(key: string, bytes: Buffer, mime: string): Promise<{ key: string; url?: string }> {
  const safe = sanitizeKey(key);
  if (getStorageDriver() === "blob") {
    const result = await put(safe, bytes, { access: "public", contentType: mime, token: blobToken(), allowOverwrite: true });
    return { key: safe, url: result.url };
  }
  const full = localPath(safe);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes);
  return { key: safe };
}

/**
 * Creates an object only if the key is absent. On Vercel Blob this uses
 * `allowOverwrite: false`; locally it uses the exclusive `wx` file flag.
 * Throws when the key already exists (so callers can reject duplicates atomically).
 */
export async function createObject(key: string, bytes: Buffer, mime: string): Promise<{ key: string; url?: string }> {
  const safe = sanitizeKey(key);
  if (getStorageDriver() === "blob") {
    const result = await put(safe, bytes, { access: "public", contentType: mime, token: blobToken(), allowOverwrite: false });
    return { key: safe, url: result.url };
  }
  const full = localPath(safe);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes, { flag: "wx" });
  return { key: safe };
}

/** Lists keys under a directory-like prefix (used by the entity-based json-blob repository). */
export async function listKeys(prefix: string): Promise<string[]> {
  const safe = sanitizeKey(prefix).replace(/\/+$/, "");
  if (getStorageDriver() === "blob") {
    const keys: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: `${safe}/`, cursor, token: blobToken() });
      for (const blob of page.blobs) keys.push(blob.pathname);
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return keys;
  }
  const root = localPath(safe);
  const result: string[] = [];
  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
      throw err;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) result.push(full.slice(path.resolve(STORAGE_ROOT).length + 1).replace(/\\/g, "/"));
    }
  }
  await walk(root);
  return result;
}

/** Reads an object, returning null when it does not exist. */
export async function getObject(key: string): Promise<Buffer | null> {
  const safe = sanitizeKey(key);
  if (getStorageDriver() === "blob") {
    try {
      const meta = await head(safe, { token: blobToken() });
      const res = await fetch(meta.url);
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (isBlobNotFound(err)) return null;
      throw err;
    }
  }
  try {
    return await readFile(localPath(safe));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/** Deletes an object; unknown keys are a no-op. */
export async function deleteObject(key: string): Promise<void> {
  const safe = sanitizeKey(key);
  if (getStorageDriver() === "blob") {
    try {
      await del(safe, { token: blobToken() });
    } catch (err) {
      if (isBlobNotFound(err)) return;
      throw err;
    }
    return;
  }
  try {
    await unlink(localPath(safe));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw err;
  }
}

/** Returns the public blob URL when explicitly configured; never fabricates a local URL. */
export function publicUrl(key: string): string | undefined {
  const base = process.env.BLOB_PUBLIC_URL?.trim();
  if (!base || getStorageDriver() !== "blob") return undefined;
  return `${base.replace(/\/+$/, "")}/${sanitizeKey(key)}`;
}
