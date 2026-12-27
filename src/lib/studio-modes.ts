// Pure shared configuration (safe to import from client and server code).

export const ASPECT_RATIOS = ["1:1", "4:3", "3:2", "16:9", "3:4", "2:3", "9:16"] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];

export const QUALITIES = ["low", "medium", "high"] as const;
export type Quality = (typeof QUALITIES)[number];

export const QUALITY_LABELS: Record<Quality, string> = {
  low: "Draft",
  medium: "Standard",
  high: "Ultra detail",
};

export const ASPECT_LABELS: Record<AspectRatio, string> = {
  "1:1": "Square",
  "4:3": "Landscape",
  "3:2": "Photo",
  "16:9": "Widescreen",
  "3:4": "Portrait",
  "2:3": "Poster",
  "9:16": "Story",
};

/** Maps an aspect ratio to the closest size supported by the image model. */
export function outputSize(aspect: AspectRatio): { size: "1024x1024" | "1536x1024" | "1024x1536"; width: number; height: number } {
  if (aspect === "1:1") return { size: "1024x1024", width: 1024, height: 1024 };
  if (aspect === "4:3" || aspect === "3:2" || aspect === "16:9") return { size: "1536x1024", width: 1536, height: 1024 };
  return { size: "1024x1536", width: 1024, height: 1536 };
}

export interface StudioSettings {
  aspect: AspectRatio;
  quality: Quality;
  count: number;
  model: string;
  style: string;
}

export const DEFAULT_SETTINGS: StudioSettings = {
  aspect: "1:1",
  quality: "medium",
  count: 1,
  model: "auto",
  style: "none",
};

export const LOGO_STYLES = ["Minimalist", "Modern", "Abstract", "Luxury", "Vintage", "Technology"] as const;

export const POSTER_FORMATS = [
  { label: "Marketing poster", aspect: "2:3" },
  { label: "Event poster", aspect: "2:3" },
  { label: "Instagram post", aspect: "1:1" },
  { label: "Instagram story", aspect: "9:16" },
  { label: "YouTube thumbnail", aspect: "16:9" },
  { label: "Promotional banner", aspect: "3:2" },
  { label: "Product advertisement", aspect: "3:4" },
  { label: "Business card", aspect: "3:2" },
] as const satisfies readonly { label: string; aspect: AspectRatio }[];

export const POSTER_STYLES = ["Bold modern", "Minimal", "Retro", "Luxury", "Playful", "Corporate", "Cinematic"] as const;
export const PRODUCT_BACKGROUNDS = [
  "Clean studio white",
  "Polished marble podium",
  "Lifestyle kitchen counter",
  "Outdoor natural setting",
  "Soft pastel gradient",
  "Dark luxury stage",
] as const;
export const PRODUCT_LIGHTING = [
  "Soft studio softbox",
  "Dramatic rim light",
  "Warm natural window light",
  "Bright high-key",
] as const;

export interface BriefField {
  key: string;
  label: string;
  type: "text" | "textarea" | "select";
  options?: readonly string[];
  placeholder?: string;
}

export const BRIEF_FIELDS: Record<"logo" | "poster" | "product", BriefField[]> = {
  logo: [
    { key: "name", label: "Business name", type: "text", placeholder: "Northwind Coffee" },
    { key: "industry", label: "Industry", type: "text", placeholder: "Specialty coffee roastery" },
    { key: "description", label: "Brand description", type: "textarea", placeholder: "Warm, artisanal and approachable, for early-morning regulars." },
    { key: "colors", label: "Preferred colors", type: "text", placeholder: "Espresso brown, cream, amber" },
    { key: "style", label: "Logo style", type: "select", options: LOGO_STYLES },
    { key: "icon", label: "Include icon", type: "select", options: ["Yes", "No"] },
  ],
  poster: [
    { key: "format", label: "Format", type: "select", options: POSTER_FORMATS.map((f) => f.label) },
    { key: "headline", label: "Headline", type: "text", placeholder: "Summer Jazz Nights" },
    { key: "brand", label: "Brand or event", type: "text", placeholder: "Harbor Sound Festival" },
    { key: "message", label: "Supporting message", type: "textarea", placeholder: "Live music every Friday · 8 PM · Free entry" },
    { key: "style", label: "Visual style", type: "select", options: POSTER_STYLES },
  ],
  product: [
    { key: "product", label: "Product", type: "text", placeholder: "Ceramic perfume bottle, amber glass" },
    { key: "background", label: "Background", type: "select", options: PRODUCT_BACKGROUNDS },
    { key: "lighting", label: "Lighting", type: "select", options: PRODUCT_LIGHTING },
    { key: "extra", label: "Extra composition notes", type: "textarea", placeholder: "Add water droplets and a sprig of lavender." },
  ],
};

export type StudioModeId =
  | "create"
  | "edit"
  | "styles"
  | "background"
  | "logo"
  | "poster"
  | "product"
  | "creations"
  | "favorites"
  | "settings";

export interface ModeConfig {
  id: StudioModeId;
  label: string;
  description: string;
  placeholder: string;
  needsImage: boolean;
  promptable: boolean;
  usesAspect: boolean;
  usesStyle: boolean;
  defaultStyle: string;
  brief?: "logo" | "poster" | "product";
  examples: string[];
}

export const STUDIO_MODES: ModeConfig[] = [
  {
    id: "create",
    label: "Create Image",
    description: "Turn a natural-language idea into original images.",
    placeholder: "Create a cinematic photograph of a futuristic city at sunset, ultra-detailed architecture, dramatic lighting.",
    needsImage: false, promptable: true, usesAspect: true, usesStyle: true, defaultStyle: "none",
    examples: [
      "Create a cinematic photograph of a futuristic city at sunset, ultra-detailed architecture, dramatic lighting.",
      "A cozy reading nook in a treehouse, golden afternoon light, watercolor style.",
      "Macro photo of a dew-covered leaf at dawn, shallow depth of field.",
    ],
  },
  {
    id: "edit",
    label: "Edit Image",
    description: "Upload a photo and describe the change. Paint a mask to target an area.",
    placeholder: "Replace the background with a beautiful beach at sunset while keeping the person unchanged.",
    needsImage: true, promptable: true, usesAspect: true, usesStyle: true, defaultStyle: "none",
    examples: [
      "Replace the background with a beautiful beach at sunset while keeping the person unchanged.",
      "Make this image look like a 90s photograph.",
      "Remove the object I painted and fill the area naturally.",
      "Change the lighting to golden hour.",
    ],
  },
  {
    id: "styles",
    label: "AI Styles",
    description: "Transform photographs into Ghibli-inspired and other artistic styles.",
    placeholder: "Optional: add details, e.g. golden hour light over a seaside village.",
    needsImage: true, promptable: true, usesAspect: false, usesStyle: true, defaultStyle: "ghibli",
    examples: [
      "Transform this photograph into a whimsical, hand-painted Japanese animated fantasy illustration, with lush scenery, warm lighting, expressive details, and a dreamy atmosphere.",
    ],
  },
  {
    id: "background",
    label: "Background Editor",
    description: "Remove or replace the background while the subject stays intact.",
    placeholder: "Replace the background with a modern minimalist studio. or: Remove the background",
    needsImage: true, promptable: true, usesAspect: false, usesStyle: false, defaultStyle: "none",
    examples: ["Remove the background", "Replace the background with a modern minimalist studio", "Replace the background with a misty pine forest at dawn"],
  },
  {
    id: "logo",
    label: "Logo Studio",
    description: "Generate logo concepts from your brand brief.",
    placeholder: "Optional extra direction, e.g. rounded corners, hidden letter mark.",
    needsImage: false, promptable: true, usesAspect: false, usesStyle: false, defaultStyle: "none", brief: "logo",
    examples: [],
  },
  {
    id: "poster",
    label: "Poster Studio",
    description: "Marketing posters, event posters, thumbnails and social formats.",
    placeholder: "Optional visual direction, e.g. lots of negative space, warm palette.",
    needsImage: false, promptable: true, usesAspect: false, usesStyle: false, defaultStyle: "none", brief: "poster",
    examples: [],
  },
  {
    id: "product",
    label: "Product Photography",
    description: "Turn product shots into studio, lifestyle and e-commerce images.",
    placeholder: "",
    needsImage: true, promptable: false, usesAspect: false, usesStyle: false, defaultStyle: "none", brief: "product",
    examples: [],
  },
  {
    id: "creations",
    label: "My Creations",
    description: "Your personal image library.",
    placeholder: "", needsImage: false, promptable: false, usesAspect: false, usesStyle: false, defaultStyle: "none", examples: [],
  },
  {
    id: "favorites",
    label: "Favorites",
    description: "Images you have starred.",
    placeholder: "", needsImage: false, promptable: false, usesAspect: false, usesStyle: false, defaultStyle: "none", examples: [],
  },
  {
    id: "settings",
    label: "Settings",
    description: "Model registry status and default generation preferences.",
    placeholder: "", needsImage: false, promptable: false, usesAspect: false, usesStyle: false, defaultStyle: "none", examples: [],
  },
];

export const MODE_BY_ID = Object.fromEntries(STUDIO_MODES.map((m) => [m.id, m])) as Record<StudioModeId, ModeConfig>;
