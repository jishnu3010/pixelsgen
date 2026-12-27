import { listCreations, serializeCreation } from "@/lib/creations";
import { jsonError, readText } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/gallery?q=&favorites=1&task= — the user's image library. */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const rows = await listCreations({
      q: readText(url.searchParams.get("q") ?? undefined, 120),
      favorites: url.searchParams.get("favorites") === "1",
      task: readText(url.searchParams.get("task") ?? undefined, 40),
    });
    return Response.json({ items: rows.map(serializeCreation) });
  } catch (err) {
    return jsonError(err);
  }
}
