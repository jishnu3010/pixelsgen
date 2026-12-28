import { jsonError, readJson } from "@/lib/http";
import { submitTextToImage } from "@/lib/pipelines";
import { requireUser, requireSameOrigin } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    requireSameOrigin(req);
    const user = await requireUser();
    const rl = await checkRateLimit(`generate:${user.id}`, { limit: 20, windowMs: 60_000 });
    if (!rl.allowed) return Response.json({ error: "Too many requests. Please wait and try again." }, { status: 429, headers: { "Retry-After": String(rl.retryAfter) } });
    const body = await readJson(req);
    const job = await submitTextToImage(body, user.id);
    return Response.json(job, { status: 202 });
  } catch (err) {
    return jsonError(err);
  }
}
