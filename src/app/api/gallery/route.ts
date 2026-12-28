import { getCurrentUser } from "@/lib/auth";
import { listCreations, serializeCreation } from "@/lib/creations";
import { AppError, jsonError, readText } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/gallery?q=&favorites=1&task=&limit=&offset= — the signed-in user's image library. */
export async function GET(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Authentication required.", 401);
    const url = new URL(req.url);
    const limitRaw = Number(url.searchParams.get("limit") ?? 60);
    const offsetRaw = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, Math.round(limitRaw))) : 60;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.round(offsetRaw)) : 0;
    const rows = await listCreations({
      userId: user.id,
      q: readText(url.searchParams.get("q") ?? undefined, 120),
      favorites: url.searchParams.get("favorites") === "1",
      task: readText(url.searchParams.get("task") ?? undefined, 40),
      limit,
      offset,
    });
    const items = rows.map(serializeCreation);
    return Response.json({ items, creations: items, limit, offset });
  } catch (err) {
    return jsonError(err);
  }
}
