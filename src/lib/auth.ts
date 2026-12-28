import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { cookies } from "next/headers";
import { repo } from "@/db/repository";
import { AppError } from "@/lib/http";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export const SESSION_COOKIE = "pixelsgen_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_MAX_AGE = Math.floor(SESSION_TTL_MS / 1000);

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;
const SALT_LEN = 16;

const globalForAuth = globalThis as typeof globalThis & {
  __pixelsgenDevSecret?: string;
  __pixelsgenDevSecretWarned?: boolean;
};

/** Fixed valid-format hash used to equalize timing on unknown-user sign-in attempts. */
const DUMMY_HASH =
  "scrypt$00000000000000000000000000000000$" + "00".repeat(KEY_LEN);

function getAuthSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new AppError("AUTH_SECRET is required in production. Set it in your environment and restart the server.", 500);
  }
  if (!globalForAuth.__pixelsgenDevSecret) {
    globalForAuth.__pixelsgenDevSecret = randomBytes(32).toString("hex");
    if (!globalForAuth.__pixelsgenDevSecretWarned) {
      globalForAuth.__pixelsgenDevSecretWarned = true;
      console.warn(
        "[pixelsgen] AUTH_SECRET is not set; using an ephemeral per-process development secret. Sessions will be invalidated on restart.",
      );
    }
  }
  return globalForAuth.__pixelsgenDevSecret;
}

function signToken(token: string): string {
  return createHmac("sha256", getAuthSecret()).update(token).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function parseStoredHash(stored: string): { salt: Buffer; expected: Buffer } | null {
  if (typeof stored !== "string") return null;
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return null;
  if (!/^[0-9a-f]{32}$/i.test(parts[1]) || !/^[0-9a-f]{128}$/i.test(parts[2])) return null;
  return { salt: Buffer.from(parts[1], "hex"), expected: Buffer.from(parts[2], "hex") };
}

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(
      password,
      salt,
      KEY_LEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024 },
      (err, derived) => (err ? reject(err) : resolve(derived)),
    );
  });
}

/** Hashes a password with scrypt (N=16384, r=8, p=1) and a 16-byte random salt. */
export async function hashPassword(password: string): Promise<string> {
  if (typeof password !== "string") throw new AppError("Password is required.", 400);
  const salt = randomBytes(SALT_LEN);
  const hash = await deriveKey(password, salt);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

/** Constant-time verification; returns false for malformed stored hashes. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    if (typeof password !== "string" || password.length > 1024) return false;
    const parsed = parseStoredHash(stored);
    if (!parsed) return false;
    const derived = await deriveKey(password, parsed.salt);
    return derived.length === parsed.expected.length && timingSafeEqual(derived, parsed.expected);
  } catch {
    return false;
  }
}

/** Performs the same scrypt work as verifyPassword without authenticating anyone. */
export async function dummyVerifyPassword(password: string): Promise<false> {
  try {
    await verifyPassword(typeof password === "string" ? password.slice(0, 1024) : "", DUMMY_HASH);
  } catch {
    // Never leak validation failures on unknown accounts.
  }
  return false;
}

function cookieOptions(secure: boolean, maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge,
  };
}

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * Creates a 32-byte random session token, stores only its SHA-256 hash in the
 * repository with a 30-day expiry, and sets the signed HttpOnly cookie.
 * Returns the raw token.
 */
export async function createSession(userId: string): Promise<string> {
  const secretReady = getAuthSecret(); // Fail fast with a clear 500 in production.
  const token = randomBytes(32).toString("base64url");
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await repo.createSession({
    id: randomUUID(),
    userId,
    tokenHash,
    expiresAt,
  });

  const signature = createHmac("sha256", secretReady).update(token).digest("base64url");
  const jar = await cookies();
  jar.set(SESSION_COOKIE, `${token}.${signature}`, cookieOptions(isProduction(), SESSION_MAX_AGE));
  return token;
}

/** Reads and verifies the signed session cookie and resolves the authenticated user. */
export async function getCurrentUser(): Promise<AuthUser | null> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (!raw) return null;

  const dot = raw.indexOf(".");
  if (dot <= 0 || raw.indexOf(".", dot + 1) !== -1) return null;
  const token = raw.slice(0, dot);
  const signature = raw.slice(dot + 1);
  // No secret in production => no valid sessions.
  let expected: string;
  try {
    expected = signToken(token);
  } catch {
    return null;
  }
  if (!safeEqual(signature, expected)) return null;

  const session = await repo.getSessionByHash(sha256Hex(token));
  if (!session) return null;
  const expiresAt = session.expiresAt instanceof Date ? session.expiresAt : new Date(session.expiresAt);
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
    await repo.deleteSession(session.id).catch(() => {});
    return null;
  }

  const user = await repo.getUserById(session.userId);
  if (!user) return null;
  return { id: user.id, email: user.email, name: user.name || user.email.split("@")[0] || "" };
}

export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) throw new AppError("Authentication required.", 401);
  return user;
}

/** Deletes the session row (if present) and clears the session cookie. */
export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (raw) {
    const dot = raw.indexOf(".");
    const token = dot > 0 ? raw.slice(0, dot) : raw;
    if (/^[A-Za-z0-9_-]+$/.test(token)) {
      const session = await repo.getSessionByHash(sha256Hex(token)).catch(() => null);
      if (session) await repo.deleteSession(session.id).catch(() => {});
    }
  }
  jar.set(SESSION_COOKIE, "", cookieOptions(isProduction(), 0));
}

/**
 * CSRF guard for mutating requests: Origin must match Host (or x-forwarded-host).
 * Requests without Origin are tolerated for curl/tests only when Sec-Fetch-Site
 * is absent or explicitly same-origin/none.
 */
export function requireSameOrigin(req: Request): void {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;
  if (method !== "POST" && method !== "PUT" && method !== "PATCH" && method !== "DELETE") return;

  const originHeader = req.headers.get("origin");
  const fetchSite = req.headers.get("sec-fetch-site");

  if (!originHeader) {
    if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
      throw new AppError("Cross-origin request rejected.", 403);
    }
    return;
  }

  let originHost: string;
  let originProtocol: string;
  try {
    const parsed = new URL(originHeader);
    originHost = parsed.host;
    originProtocol = parsed.protocol;
  } catch {
    throw new AppError("Invalid Origin header.", 403);
  }

  const hosts = [req.headers.get("x-forwarded-host"), req.headers.get("host")]
    .filter((value): value is string => Boolean(value))
    .flatMap((value) => value.split(",").map((part) => part.trim()))
    .concat((() => {
      try {
        return [new URL(req.url).host];
      } catch {
        return [];
      }
    })())
    .map((host) => {
      try {
        return new URL(`http://${host}`).host.toLowerCase();
      } catch {
        return host.toLowerCase();
      }
    });

  if (!hosts.includes(originHost.toLowerCase())) {
    throw new AppError("Cross-origin request rejected.", 403);
  }

  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (
    (originProtocol !== "http:" && originProtocol !== "https:") ||
    (forwardedProto && `${forwardedProto}:` !== originProtocol)
  ) {
    throw new AppError("Cross-origin request rejected.", 403);
  }
}
