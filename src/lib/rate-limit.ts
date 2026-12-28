import { AppError } from "@/lib/http";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfter: number;
}

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

export const RATE_LIMITS = {
  auth: { limit: 15, windowMs: 15 * 60 * 1000 },
  generate: { limit: 20, windowMs: 60 * 60 * 1000 },
  upload: { limit: 30, windowMs: 60 * 60 * 1000 },
  interpret: { limit: 60, windowMs: 60 * 1000 },
  gallery: { limit: 120, windowMs: 60 * 1000 },
  default: { limit: 20, windowMs: 60 * 60 * 1000 },
} as const satisfies Record<string, RateLimitOptions>;

export type RateLimitScope = keyof typeof RATE_LIMITS;

interface Bucket {
  hits: number[];
  windowMs: number;
}

const PRUNE_INTERVAL_MS = 60 * 1000;
const MAX_BUCKETS = 10_000;

const globalForRateLimit = globalThis as typeof globalThis & {
  __pixelsgenRateLimit?: Map<string, Bucket>;
  __pixelsgenRateLimitPrunedAt?: number;
};

function buckets(): Map<string, Bucket> {
  if (!globalForRateLimit.__pixelsgenRateLimit) {
    globalForRateLimit.__pixelsgenRateLimit = new Map();
  }
  return globalForRateLimit.__pixelsgenRateLimit;
}

function prune(now: number): void {
  const store = buckets();
  for (const [key, bucket] of store) {
    const cutoff = now - bucket.windowMs;
    const active = bucket.hits.filter((ts) => ts > cutoff);
    if (active.length === 0) store.delete(key);
    else bucket.hits = active;
  }
  globalForRateLimit.__pixelsgenRateLimitPrunedAt = now;
}

function maybePrune(now: number): void {
  const last = globalForRateLimit.__pixelsgenRateLimitPrunedAt ?? 0;
  if (now - last > PRUNE_INTERVAL_MS || buckets().size > MAX_BUCKETS) prune(now);
}

function envNumber(name: string, fallback: number, min: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw >= min ? Math.floor(raw) : fallback;
}

/** Sliding-window in-memory rate limiter. */
export function checkRateLimit(
  key: string,
  opts?: Partial<RateLimitOptions>,
): RateLimitResult {
  const limit = opts?.limit ?? envNumber("RATE_LIMIT_MAX", RATE_LIMITS.default.limit, 1);
  const windowMs = opts?.windowMs ?? envNumber("RATE_LIMIT_WINDOW_MS", RATE_LIMITS.default.windowMs, 1000);
  if (process.env.RATE_LIMIT_DISABLED === "1") {
    return { allowed: true, remaining: limit, retryAfter: 0 };
  }

  const now = Date.now();
  maybePrune(now);
  const store = buckets();
  const cutoff = now - windowMs;
  const bucket = store.get(key);
  const active = (bucket?.hits ?? []).filter((ts) => ts > cutoff);

  if (active.length >= limit) {
    store.set(key, { hits: active, windowMs });
    const retryAfter = Math.max(1, Math.ceil((active[0] + windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfter };
  }

  active.push(now);
  store.set(key, { hits: active, windowMs });
  return { allowed: true, remaining: Math.max(0, limit - active.length), retryAfter: 0 };
}

export function clientIdentity(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 128);
  }
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 128);
  return "local";
}

/** Convenience wrapper: throws AppError(429) when the scope's quota is exhausted. */
export function enforceRateLimit(
  req: Request,
  scope: RateLimitScope | (string & {}),
  identity?: string,
  opts?: Partial<RateLimitOptions>,
): RateLimitResult {
  const config = RATE_LIMITS[scope as RateLimitScope] ?? RATE_LIMITS.default;
  const resolved = identity?.trim() || clientIdentity(req);
  const result = checkRateLimit(`${scope}:${resolved}`, {
    limit: opts?.limit ?? config.limit,
    windowMs: opts?.windowMs ?? config.windowMs,
  });
  if (!result.allowed) {
    throw new AppError("Too many requests. Please try again later.", 429);
  }
  return result;
}
