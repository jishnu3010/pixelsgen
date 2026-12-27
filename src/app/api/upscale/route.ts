import { jsonError, readForm } from "@/lib/http";
import { submitImageEdit } from "@/lib/pipelines";

export const runtime = "nodejs";

/** POST /api/upscale — multipart: image. Requires a configured super-resolution model (LOCAL_UPSCALER_URL + checkpoint). */
export async function POST(req: Request) {
  try {
    const form = await readForm(req);
    const job = await submitImageEdit(form, "upscale");
    return Response.json(job, { status: 202 });
  } catch (err) {
    return jsonError(err);
  }
}
