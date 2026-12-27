// Typed client for the PixelForge API routes.
import type { ModelStatus } from "@/lib/models";
import type { Interpretation } from "@/lib/prompt";

export interface Creation {
  id: string;
  title: string;
  prompt: string;
  task: string;
  model: string;
  style: string | null;
  width: number;
  height: number;
  quality: string | null;
  favorite: boolean;
  createdAt: string;
  url: string;
  downloadUrl: string;
}

export interface JobInfo {
  id: string;
  type: string;
  status: "queued" | "running" | "succeeded" | "failed";
  progress: number;
  stage: string;
  error: string | null;
  interpretation: Interpretation | null;
  resultIds: string[];
  results: Creation[];
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { cache: "no-store", ...init });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error((data && typeof data.error === "string" && data.error) || `Request failed (${res.status})`);
  }
  return data as T;
}

function postJson<T>(path: string, body: unknown): Promise<T> {
  return call<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export const api = {
  generate: (body: unknown) => postJson<{ id: string }>("/api/generate", body),
  logo: (body: unknown) => postJson<{ id: string }>("/api/logo/generate", body),
  poster: (body: unknown) => postJson<{ id: string }>("/api/poster/generate", body),
  form: (path: string, form: FormData) => call<{ id: string }>(path, { method: "POST", body: form }),
  job: (id: string) => call<JobInfo>(`/api/jobs/${id}`),
  gallery: (params: { q?: string; favorites?: boolean; task?: string }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.favorites) qs.set("favorites", "1");
    if (params.task) qs.set("task", params.task);
    return call<{ items: Creation[] }>(`/api/gallery?${qs.toString()}`);
  },
  setFavorite: (id: string, favorite: boolean) =>
    call<Creation>(`/api/gallery/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ favorite }),
    }),
  remove: (id: string) => call<{ ok: boolean }>(`/api/gallery/${id}`, { method: "DELETE" }),
  models: () => call<{ models: ModelStatus[]; providers: { openai: boolean } }>("/api/models"),
  interpret: (body: { prompt: string; hasImage: boolean; hasMask: boolean; style?: string }) =>
    postJson<Interpretation>("/api/interpret", body),
};

/** Fetches a stored creation and turns it into a File so it can be re-used as an edit source. */
export async function creationToFile(id: string, name = "source.png"): Promise<File> {
  const res = await fetch(`/api/gallery/${id}/file`, { cache: "no-store" });
  if (!res.ok) throw new Error("Could not load that image.");
  const blob = await res.blob();
  return new File([blob], name, { type: blob.type || "image/png" });
}

export async function urlToFile(url: string, name = "image.png"): Promise<File> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Could not load the image.");
  const blob = await res.blob();
  return new File([blob], name, { type: blob.type || "image/png" });
}
