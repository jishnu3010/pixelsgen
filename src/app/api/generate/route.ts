import { jsonError, readJson } from "@/lib/http";
import { submitTextToImage } from "@/lib/pipelines";

export const runtime = "nodejs";

/** POST /api/generate — text-to-image. Returns a queued job (202); poll GET /api/jobs/{id}. */
export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const job = await submitTextToImage(body);
    return Response.json(job, { status: 202 });
  } catch (err) {
    return jsonError(err);
  }
}
