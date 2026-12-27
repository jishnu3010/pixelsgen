import { jsonError, readForm } from "@/lib/http";
import { submitImageEdit } from "@/lib/pipelines";

export const runtime = "nodejs";

/** POST /api/background/remove — multipart: image. Prompt-based removal unless a segmentation model is configured. */
export async function POST(req: Request) {
  try {
    const form = await readForm(req);
    const job = await submitImageEdit(form, "background-remove");
    return Response.json(job, { status: 202 });
  } catch (err) {
    return jsonError(err);
  }
}
