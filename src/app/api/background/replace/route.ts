import { jsonError, readForm } from "@/lib/http";
import { submitImageEdit } from "@/lib/pipelines";

export const runtime = "nodejs";

/** POST /api/background/replace — multipart: image + prompt describing the new background. */
export async function POST(req: Request) {
  try {
    const form = await readForm(req);
    const job = await submitImageEdit(form, "background-replace");
    return Response.json(job, { status: 202 });
  } catch (err) {
    return jsonError(err);
  }
}
