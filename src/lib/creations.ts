import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { repo, type CreationRow, type JobRow } from "@/db/repository";
import { deleteObject, getObject, publicUrl, putObject } from "@/lib/storage";
import type { GenSettings, ImageUpload } from "./http";
import { AppError, safeErrorMessage } from "./http";
import type { ModelStatus } from "./models";
import type { Interpretation } from "./prompt";
import { runInference, sizeForAspect, type GeneratedImage, type InferenceOperation } from "./providers";

const DEFAULT_TIMEOUT_MS = Number(process.env.INFERENCE_TIMEOUT_MS ?? 240_000);

export interface Plan {
  userId: string;
  jobType: string;
  task: string;
  model: ModelStatus;
  title: string;
  prompt: string;
  negativePrompt?: string;
  mode: "generate" | "edit";
  settings: GenSettings;
  source?: ImageUpload;
  mask?: ImageUpload;
  interpretation: Interpretation | null;
}

function extForMime(mime: string): string {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/webp") return "webp";
  return "png";
}

export async function saveFile(folder: "generated" | "uploads", bytes: Buffer, mime = "image/png"): Promise<string> {
  const ext = extForMime(mime);
  const key = `${folder}/${randomUUID()}.${ext}`;
  await putObject(key, bytes, mime);
  return key;
}

async function updateJob(id: string, patch: Partial<{ status: string; progress: number; stage: string; resultIds: string[]; error: string | null; updatedAt: Date }>) {
  return repo.updateJob(id, { ...patch, updatedAt: new Date() });
}

function operationForPlan(plan: Plan): InferenceOperation {
  if (plan.mode === "generate") return "text-to-image";
  if (plan.task === "inpainting" || plan.mask) return "inpaint";
  if (plan.task === "background-remove" || plan.jobType === "background-remove") return "background-remove";
  if (plan.task === "super-resolution" || plan.jobType === "upscale") return "upscale";
  if (plan.task === "face-restoration") return "face-enhance";
  // background-replace and general edits
  return "image-to-image";
}

async function withTimeout<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("timeout")), ms);
  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

/** Creates a queued job and processes it after the HTTP response has been sent. */
export async function startPlan(plan: Plan) {
  if (!plan.userId) throw new AppError("Authentication required.", 401);
  const job = await repo.createJob({
    userId: plan.userId,
    type: plan.jobType,
    prompt: plan.prompt,
    interpretation: plan.interpretation,
    status: "queued",
    progress: 5,
    stage: "Queued",
  });
  after(() => {
    void runPlan(job.id, plan).catch((err) => {
      console.error(`[job ${job.id}] unhandled`, err);
    });
  });
  return job;
}

async function runPlan(jobId: string, plan: Plan) {
  try {
    await updateJob(jobId, { status: "running", progress: 15, stage: "Preparing inputs" });
    const { size, width, height } = sizeForAspect(plan.settings.aspect);
    const prompt = plan.negativePrompt ? `${plan.prompt}\n\nAvoid: ${plan.negativePrompt}` : plan.prompt;
    const operation = operationForPlan(plan);

    await updateJob(jobId, { progress: 30, stage: `Running ${plan.model.name}` });

    const images = await withTimeout(DEFAULT_TIMEOUT_MS, async (signal) => {
      await updateJob(jobId, { progress: 45, stage: `Generating with ${plan.model.name}` });
      const out: GeneratedImage[] = [];
      const count = Math.max(1, plan.settings.count);
      for (let i = 0; i < count; i++) {
        const batch = await runInference({
          operation,
          model: plan.model,
          prompt,
          negativePrompt: plan.negativePrompt,
          image: plan.source ? { bytes: plan.source.bytes, mime: plan.source.mime } : undefined,
          mask: plan.mask ? { bytes: plan.mask.bytes, mime: plan.mask.mime } : undefined,
          size,
          signal,
        });
        out.push(...batch);
        const pct = 45 + Math.round(((i + 1) / count) * 35);
        await updateJob(jobId, { progress: Math.min(80, pct), stage: `Generated ${out.length}/${count}` });
      }
      return out;
    });

    await updateJob(jobId, { progress: 85, stage: "Saving results" });
    const ids: string[] = [];
    for (const image of images) {
      const filePath = await saveFile("generated", image.bytes, image.mime || "image/png");
      const row = await repo.createCreation({
        userId: plan.userId,
        title: plan.title,
        prompt: plan.prompt,
        negativePrompt: plan.negativePrompt ?? null,
        task: plan.task,
        model: plan.model.id,
        style: plan.settings.style ?? null,
        width,
        height,
        quality: plan.settings.quality,
        filePath,
        mimeType: image.mime || "image/png",
        jobId,
      });
      ids.push(row.id);
    }
    if (ids.length === 0) throw new AppError("The model returned no images.", 502);

    await updateJob(jobId, { status: "succeeded", progress: 100, stage: "Done", resultIds: ids, error: null });
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.message.includes("timeout") || err.message.includes("aborted"));
    const message = isTimeout
      ? "Generation timed out. Please try again with a simpler request."
      : safeErrorMessage(err, "Generation failed.");
    console.error(`[job ${jobId}]`, message);
    await updateJob(jobId, {
      status: isTimeout ? "failed" : "failed",
      progress: 100,
      stage: isTimeout ? "Timed out" : "Failed",
      error: message,
    }).catch(() => {});
  }
}

export async function getJob(id: string, userId?: string): Promise<JobRow | null> {
  const row = await repo.getJob(id);
  if (!row) return null;
  if (userId && row.userId !== userId) return null;
  return row;
}

export async function getCreation(id: string, userId?: string): Promise<CreationRow | null> {
  const row = await repo.getCreation(id);
  if (!row) return null;
  if (userId && row.userId !== userId) return null;
  return row;
}

export async function getCreationsByIds(ids: string[], userId?: string): Promise<CreationRow[]> {
  if (ids.length === 0) return [];
  const rows = await Promise.all(ids.map((id) => repo.getCreation(id)));
  return rows
    .filter((r): r is CreationRow => Boolean(r && (!userId || r.userId === userId)))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export async function listCreations(filter: { userId: string; q?: string; favorites?: boolean; task?: string; limit?: number; offset?: number }) {
  return repo.listCreations({
    userId: filter.userId,
    q: filter.q,
    favorites: filter.favorites,
    task: filter.task,
    limit: filter.limit ?? 60,
    offset: filter.offset ?? 0,
  });
}

export async function setFavorite(id: string, favorite: boolean, userId: string) {
  const existing = await getCreation(id, userId);
  if (!existing) return null;
  return repo.updateCreation(id, { favorite });
}

export async function deleteCreation(id: string, userId: string): Promise<boolean> {
  const row = await getCreation(id, userId);
  if (!row) return false;
  const removed = await repo.deleteCreation(id);
  if (removed) {
    await deleteObject(row.filePath).catch(() => {});
  }
  return removed;
}

export function serializeCreation(row: CreationRow) {
  return {
    id: row.id,
    title: row.title,
    prompt: row.prompt,
    task: row.task,
    model: row.model,
    style: row.style,
    width: row.width,
    height: row.height,
    quality: row.quality,
    favorite: row.favorite,
    createdAt: row.createdAt.toISOString(),
    url: `/api/gallery/${row.id}/file`,
    downloadUrl: `/api/gallery/${row.id}/file?download=1`,
  };
}

export async function getCreationFile(row: CreationRow): Promise<{ bytes: Buffer; mime: string } | { redirect: string } | null> {
  const external = publicUrl(row.filePath);
  if (external) return { redirect: external };
  const bytes = await getObject(row.filePath);
  if (!bytes) return null;
  return { bytes, mime: row.mimeType || "image/png" };
}
