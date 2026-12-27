import { jsonError, readForm } from "@/lib/http";
import { submitImageEdit } from "@/lib/pipelines";

export const runtime = "nodejs";

/** POST /api/inpaint — multipart: image + mask (PNG, transparent = area to regenerate) + prompt. */
export async function POST(req: Request) {
  try {
    const form = await readForm(req);
    const job = await submitImageEdit(form, "inpaint");
    return Response.json(job, { status: 202 });
  } catch (err) {
    return jsonError(err);
  }
}
