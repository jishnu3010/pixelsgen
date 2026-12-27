import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, desc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import { after } from "next/server";
import { db } from "@/db";
import { creations, jobs } from "@/db/schema";
import type { GenSettings, ImageUpload } from "./http";
import { AppError } from "./http";
import type { ModelStatus } from "./models";
import type { Interpretation } from "./prompt";
import { editImages, generateImages, sizeForAspect, type GeneratedImage } from "./providers";

const ROOT = /*turbopackIgnore: true*/ process.cwd();

export interface Plan {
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

export async function saveFile(folder: "generated" | "uploads", bytes: Buffer, ext: string): Promise<string> {
  const dir = path.join(ROOT, folder);
  await mkdir(dir, { recursive: true });
  const name = `${randomUUID()}.${ext}`;
  await writeFile(path.join(dir, name), bytes);
  return `${folder}/${name}`;
}

export function absolutePath(relative: string): string {
  return path.join(ROOT, relative);
}

async function updateJob(id: string, patch: Partial<typeof jobs.$inferInsert>) {
  await db.update(jobs).set({ ...patch, updatedAt: new Date() }).where(eq(jobs.id, id));
}

/** Creates a queued job and processes it after the HTTP response has been sent. */
export async function startPlan(plan: Plan) {
  const [job] = await db
    .insert(jobs)
    .values({
      type: plan.jobType,
      prompt: plan.prompt,
      interpretation: plan.interpretation,
      status: "queued",
      stage: "Queued",
      progress: 5,
    })
    .returning();
  after(() => runPlan(job.id, plan));
  return job;
}

async function runPlan(jobId: string, plan: Plan) {
  try {
    await updateJob(jobId, { status: "running", progress: 15, stage: "Preparing inputs" });
    const { size, width, height } = sizeForAspect(plan.settings.aspect);
    const prompt = plan.negativePrompt ? `${plan.prompt}\n\nAvoid: ${plan.negativePrompt}` : plan.prompt;

    await updateJob(jobId, { progress: 30, stage: `Running ${plan.model.name}` });
    let images: GeneratedImage[];
    if (plan.mode === "generate") {
      images = await generateImages({ prompt, size, quality: plan.settings.quality, n: plan.settings.count });
    } else {
      if (!plan.source) throw new AppError("Source image is missing.", 400);
      images = await editImages({
        image: plan.source,
        mask: plan.mask ? { bytes: plan.mask.bytes, name: "mask.png" } : undefined,
        prompt,
        size,
        quality: plan.settings.quality,
        n: plan.settings.count,
      });
    }

    await updateJob(jobId, { progress: 85, stage: "Saving results" });
    const ids: string[] = [];
    for (const image of images) {
      const filePath = await saveFile("generated", image.bytes, "png");
      const [row] = await db
        .insert(creations)
        .values({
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
          mimeType: image.mime,
          jobId,
        })
        .returning({ id: creations.id });
      ids.push(row.id);
    }
    if (ids.length === 0) throw new AppError("The model returned no images.", 502);

    await updateJob(jobId, { status: "succeeded", progress: 100, stage: "Done", resultIds: ids });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Generation failed.";
    console.error(`[job ${jobId}]`, message);
    await updateJob(jobId, { status: "failed", progress: 100, stage: "Failed", error: message }).catch(() => {});
  }
}

export async function getJob(id: string) {
  const [row] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
  return row ?? null;
}

export async function getCreation(id: string) {
  const [row] = await db.select().from(creations).where(eq(creations.id, id)).limit(1);
  return row ?? null;
}

export async function getCreationsByIds(ids: string[]) {
  if (ids.length === 0) return [];
  return db.select().from(creations).where(inArray(creations.id, ids)).orderBy(desc(creations.createdAt));
}

export async function listCreations(filter: { q?: string; favorites?: boolean; task?: string }) {
  const conditions: SQL[] = [];
  if (filter.q) {
    const pattern = `%${filter.q.replace(/[%_]/g, "\\$&")}%`;
    const match = or(ilike(creations.title, pattern), ilike(creations.prompt, pattern));
    if (match) conditions.push(match);
  }
  if (filter.favorites) conditions.push(eq(creations.favorite, true));
  if (filter.task) conditions.push(eq(creations.task, filter.task));
  return db
    .select()
    .from(creations)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(creations.createdAt))
    .limit(200);
}

export async function setFavorite(id: string, favorite: boolean) {
  const [row] = await db.update(creations).set({ favorite }).where(eq(creations.id, id)).returning();
  return row ?? null;
}

export async function deleteCreation(id: string): Promise<boolean> {
  const row = await getCreation(id);
  if (!row) return false;
  await db.delete(creations).where(eq(creations.id, id));
  await unlink(absolutePath(row.filePath)).catch(() => {});
  return true;
}

export function serializeCreation(row: typeof creations.$inferSelect) {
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
