import { jsonError, readForm } from "@/lib/http";
import { submitImageEdit } from "@/lib/pipelines";
import { requireUser, requireSameOrigin } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    requireSameOrigin(req);
    const user = await requireUser();
    const rl = await checkRateLimit(`bg-replace:${user.id}`, { limit: 20, windowMs: 60_000 });
    if (!rl.allowed) return Response.json({ error: "Too many requests. Please wait and try again." }, { status: 429, headers: { "Retry-After": String(rl.retryAfter) } });
    const form = await readForm(req);
    const job = await submitImageEdit(form, user.id, "background-replace");
    return Response.json(job, { status: 202 });
  } catch (err) {
    return jsonError(err);
  }
}
