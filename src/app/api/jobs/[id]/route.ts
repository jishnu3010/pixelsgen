import { getCreationsByIds, getJob, serializeCreation } from "@/lib/creations";
import { AppError, UUID_RE, jsonError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/jobs/{id} — job status, progress, interpretation and finished results. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!UUID_RE.test(id)) throw new AppError("Invalid job id.", 400);
    const job = await getJob(id);
    if (!job) throw new AppError("Job not found.", 404);
    const rows = await getCreationsByIds(job.resultIds ?? []);
    return Response.json({ ...job, results: rows.map(serializeCreation) });
  } catch (err) {
    return jsonError(err);
  }
}
