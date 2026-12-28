import { destroySession, requireSameOrigin } from "@/lib/auth";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/auth/signout — deletes the server session and clears the cookie. */
export async function POST(req: Request) {
  try {
    requireSameOrigin(req);
    await destroySession();
    return Response.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
