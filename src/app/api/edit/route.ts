import { jsonError, readForm } from "@/lib/http";
import { submitImageEdit } from "@/lib/pipelines";

export const runtime = "nodejs";

/**
 * POST /api/edit — multipart image-to-image. The prompt interpreter decides the route
 * (edit, background replace/remove, upscale, style transform, product shot).
 */
export async function POST(req: Request) {
  try {
    const form = await readForm(req);
    const job = await submitImageEdit(form);
    return Response.json(job, { status: 202 });
  } catch (err) {
    return jsonError(err);
  }
}
