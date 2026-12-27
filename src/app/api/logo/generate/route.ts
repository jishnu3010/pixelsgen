import { jsonError, readJson } from "@/lib/http";
import { submitLogo } from "@/lib/pipelines";

export const runtime = "nodejs";

/** POST /api/logo/generate — JSON: { brief: {name, industry, description, colors, style, icon}, count, quality, model }. */
export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const job = await submitLogo(body);
    return Response.json(job, { status: 202 });
  } catch (err) {
    return jsonError(err);
  }
}
