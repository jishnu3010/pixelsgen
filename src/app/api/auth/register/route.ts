import { randomUUID } from "node:crypto";
import { repo } from "@/db/repository";
import { createSession, hashPassword, requireSameOrigin } from "@/lib/auth";
import { AppError, jsonError, readJson } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DUPLICATE_MESSAGE = "An account with these details already exists.";

/** POST /api/auth/register — creates a user and starts a signed session. */
export async function POST(req: Request) {
  try {
    requireSameOrigin(req);
    enforceRateLimit(req, "auth");

    const body = await readJson(req);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const rawName = typeof body.name === "string" ? body.name.replace(/[\u0000-\u001F\u007F]/g, " ").trim() : "";

    if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
      throw new AppError("Enter a valid email address.", 400);
    }
    if (password.length < 8 || password.length > 128) {
      throw new AppError("Password must be between 8 and 128 characters.", 400);
    }

    const name = (rawName || email.split("@")[0]).slice(0, 80);
    const existing = await repo.getUserByEmail(email);
    if (existing) throw new AppError(DUPLICATE_MESSAGE, 409);

    const passwordHash = await hashPassword(password);
    let user;
    try {
      user = await repo.createUser({ id: randomUUID(), email, name, passwordHash });
    } catch (err) {
      const detail = err instanceof Error ? err.message : "";
      if (detail.includes("23505") || /\b(duplicate|unique)\b/i.test(detail)) {
        throw new AppError(DUPLICATE_MESSAGE, 409);
      }
      throw err;
    }

    await createSession(user.id);
    return Response.json(
      { user: { id: user.id, email: user.email, name: user.name || name } },
      { status: 201 },
    );
  } catch (err) {
    return jsonError(err);
  }
}
