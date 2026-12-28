import { getCurrentUser } from "@/lib/auth";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/auth/me — returns the signed-in user or 401. */
export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
    return Response.json({ user });
  } catch (err) {
    return jsonError(err);
  }
}
