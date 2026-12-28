import { repo } from "@/db/repository";
import { createSession, dummyVerifyPassword, requireSameOrigin, verifyPassword } from "@/lib/auth";
import { AppError, jsonError, readJson } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INVALID_CREDENTIALS = "Invalid email or password.";

/** POST /api/auth/signin — verifies credentials and starts a signed session. */
export async function POST(req: Request) {
  try {
    requireSameOrigin(req);
    enforceRateLimit(req, "auth");

    const body = await readJson(req);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!email || !password) {
      if (password) await dummyVerifyPassword(password);
      throw new AppError(INVALID_CREDENTIALS, 401);
    }

    const user = await repo.getUserByEmail(email);
    if (!user) {
      await dummyVerifyPassword(password);
      throw new AppError(INVALID_CREDENTIALS, 401);
    }
    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) throw new AppError(INVALID_CREDENTIALS, 401);

    await createSession(user.id);
    return Response.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name || user.email.split("@")[0] || "",
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
