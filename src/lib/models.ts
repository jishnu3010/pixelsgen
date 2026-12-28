import fs from "node:fs";
import path from "node:path";
import { AppError } from "./http";

/**
 * Model registry. Every model is described declaratively; availability is computed
 * from environment variables and checkpoint files on disk. Nothing is faked: if a
 * model is not configured, requests that need it fail with HTTP 503 and the reason.
 */

export type ModelCategory =
  | "text-to-image"
  | "image-to-image"
  | "inpainting"
  | "controlnet"
  | "background-removal"
  | "super-resolution"
  | "face-restoration";

export type ModelAdapter = "openai-images" | "http-worker" | "hf-zerogpu";

export interface ModelSpec {
  id: string;
  name: string;
  description: string;
  categories: ModelCategory[];
  capabilities: string[];
  adapter: ModelAdapter;
  checkpointPath?: string;
  requiredEnv: string[];
  vramGB: number | null;
}

export interface ModelStatus extends ModelSpec {
  available: boolean;
  reason: string;
}

/** Adapters that have working code in this build (HTTP adapters are implemented in providers.ts; availability is gated on env). */
const IMPLEMENTED_ADAPTERS: ModelAdapter[] = ["openai-images", "http-worker", "hf-zerogpu"];

const REGISTRY: ModelSpec[] = [
  {
    id: "openai-gpt-image",
    name: "GPT Image (OpenAI API)",
    description: "Cloud text-to-image, prompt-based editing and masked inpainting.",
    categories: ["text-to-image", "image-to-image", "inpainting"],
    capabilities: ["Text-to-image", "Prompt-based editing", "Masked inpainting", "Multiple variations", "Quality levels"],
    adapter: "openai-images",
    requiredEnv: ["OPENAI_API_KEY"],
    vramGB: null,
  },
  {
    id: "sdxl-base-1.0",
    name: "SDXL Base 1.0 (local worker)",
    description: "Local worker (FastAPI/HF Space) text-to-image checkpoint with negative prompts.",
    categories: ["text-to-image"],
    capabilities: ["Text-to-image", "Negative prompts", "Local / private"],
    adapter: "http-worker",
    checkpointPath: "checkpoints/sdxl-base-1.0",
    requiredEnv: ["INFERENCE_URL"],
    vramGB: 10,
  },
  {
    id: "qwen-image-edit",
    name: "Qwen Image Edit (HF ZeroGPU)",
    description: "Instruction-based editing and masked inpainting from a Hugging Face Space.",
    categories: ["image-to-image", "inpainting"],
    capabilities: ["Instruction editing", "Masked inpainting", "Hugging Face Spaces"],
    adapter: "hf-zerogpu",
    checkpointPath: "checkpoints/qwen-image-edit",
    requiredEnv: ["HF_SPACE_URL"],
    vramGB: 44,
  },
  {
    id: "birefnet",
    name: "BiRefNet (background matting, local worker)",
    description: "Precise foreground segmentation for true transparent cut-outs.",
    categories: ["background-removal"],
    capabilities: ["Alpha matte", "Transparent PNG output"],
    adapter: "http-worker",
    checkpointPath: "checkpoints/birefnet",
    requiredEnv: ["INFERENCE_URL"],
    vramGB: 4,
  },
  {
    id: "realesrgan-x4plus",
    name: "Real-ESRGAN x4plus (local worker)",
    description: "Super-resolution upscaling for sharper, larger exports.",
    categories: ["super-resolution"],
    capabilities: ["4x upscaling", "Detail enhancement"],
    adapter: "http-worker",
    checkpointPath: "checkpoints/RealESRGAN_x4plus.pth",
    requiredEnv: ["INFERENCE_URL"],
    vramGB: 4,
  },
  {
    id: "gfpgan-v1.4",
    name: "GFPGAN v1.4",
    description: "Face restoration for portraits.",
    categories: ["face-restoration"],
    capabilities: ["Face restoration"],
    adapter: "http-worker",
    checkpointPath: "checkpoints/GFPGANv1.4.pth",
    requiredEnv: ["INFERENCE_URL"],
    vramGB: 3,
  },
];

export function getModelStatuses(): ModelStatus[] {
  return REGISTRY.map((spec) => {
    const missingEnv = spec.requiredEnv.filter((key) => !process.env[key]);
    const checkpointMissing = spec.checkpointPath
      ? !fs.existsSync(path.join(/*turbopackIgnore: true*/ process.cwd(), spec.checkpointPath))
      : false;

    let reason = "Ready.";
    if (!IMPLEMENTED_ADAPTERS.includes(spec.adapter)) {
      reason = `Adapter "${spec.adapter}" is registered but not implemented in this build.`;
    } else if (missingEnv.length > 0) {
      reason = `Not configured: set ${missingEnv.join(", ")}.`;
    } else if (checkpointMissing) {
      reason = `Checkpoint not found at ${spec.checkpointPath}.`;
    }
    return { ...spec, available: reason === "Ready.", reason };
  });
}

/** Picks the requested model (or the first ready one) for a capability category. Throws 503 when none is ready. */
export function resolveModel(category: ModelCategory, requested?: string): ModelStatus {
  const candidates = getModelStatuses().filter((m) => m.categories.includes(category));
  if (requested && requested !== "auto") {
    const match = candidates.find((m) => m.id === requested);
    if (!match) throw new AppError(`Model "${requested}" does not support ${category}.`, 400);
    if (!match.available) throw new AppError(`${match.name} is not available. ${match.reason}`, 503);
    return match;
  }
  const ready = candidates.find((m) => m.available);
  if (!ready) {
    const reasons = candidates.map((m) => `${m.name}: ${m.reason}`).join(" ");
    throw new AppError(`No ${category} model is configured. ${reasons}`, 503);
  }
  return ready;
}
