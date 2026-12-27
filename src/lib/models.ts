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

export type ModelAdapter = "openai-images" | "local-diffusers" | "local-segmentation" | "local-upscaler" | "local-face";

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

/** Adapters that have working code in this build. Others are reserved integration points. */
const IMPLEMENTED_ADAPTERS: ModelAdapter[] = ["openai-images"];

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
    name: "SDXL Base 1.0 (local)",
    description: "Local Diffusers text-to-image checkpoint with negative prompts.",
    categories: ["text-to-image"],
    capabilities: ["Text-to-image", "Negative prompts", "Local / private"],
    adapter: "local-diffusers",
    checkpointPath: "checkpoints/sdxl-base-1.0",
    requiredEnv: ["LOCAL_DIFFUSERS_URL"],
    vramGB: 10,
  },
  {
    id: "sd-inpainting-1.5",
    name: "SD Inpainting (local)",
    description: "Local inpainting checkpoint for mask-based object removal and addition.",
    categories: ["inpainting"],
    capabilities: ["Masked inpainting"],
    adapter: "local-diffusers",
    checkpointPath: "checkpoints/sd-inpainting",
    requiredEnv: ["LOCAL_DIFFUSERS_URL"],
    vramGB: 6,
  },
  {
    id: "controlnet-canny",
    name: "ControlNet Canny (local)",
    description: "Structure-preserving image-to-image guided by edges.",
    categories: ["controlnet", "image-to-image"],
    capabilities: ["Structure preservation", "Pose / edge guidance"],
    adapter: "local-diffusers",
    checkpointPath: "checkpoints/controlnet-canny",
    requiredEnv: ["LOCAL_DIFFUSERS_URL"],
    vramGB: 8,
  },
  {
    id: "birefnet",
    name: "BiRefNet (background matting)",
    description: "Precise foreground segmentation for true transparent cut-outs.",
    categories: ["background-removal"],
    capabilities: ["Alpha matte", "Transparent PNG output"],
    adapter: "local-segmentation",
    checkpointPath: "checkpoints/birefnet",
    requiredEnv: ["LOCAL_SEGMENTATION_URL"],
    vramGB: 4,
  },
  {
    id: "realesrgan-x4plus",
    name: "Real-ESRGAN x4plus",
    description: "Super-resolution upscaling for sharper, larger exports.",
    categories: ["super-resolution"],
    capabilities: ["4x upscaling", "Detail enhancement"],
    adapter: "local-upscaler",
    checkpointPath: "checkpoints/RealESRGAN_x4plus.pth",
    requiredEnv: ["LOCAL_UPSCALER_URL"],
    vramGB: 4,
  },
  {
    id: "gfpgan-v1.4",
    name: "GFPGAN v1.4",
    description: "Face restoration for portraits.",
    categories: ["face-restoration"],
    capabilities: ["Face restoration"],
    adapter: "local-face",
    checkpointPath: "checkpoints/GFPGANv1.4.pth",
    requiredEnv: ["LOCAL_FACE_URL"],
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
