import { jsonError, readJson } from "@/lib/http";
import { submitPoster } from "@/lib/pipelines";

export const runtime = "nodejs";

/** POST /api/poster/generate — JSON: { brief: {format, headline, brand, message, style}, count, quality, model }. */
export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const job = await submitPoster(body);
    return Response.json(job, { status: 202 });
  } catch (err) {
    return jsonError(err);
  }
}
