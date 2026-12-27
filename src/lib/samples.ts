// Showcase artwork shipped in /public/samples (original, generated for this project).

export interface SampleArt {
  id: string;
  title: string;
  category: "Ghibli-inspired" | "Portrait" | "Retro 1990s" | "Futuristic city" | "Product" | "Logo" | "Poster" | "Digital art";
  src: string;
  prompt: string;
  aspect: "square" | "portrait" | "landscape";
}

export const SAMPLES: SampleArt[] = [
  {
    id: "ghibli",
    title: "Hand-painted countryside",
    category: "Ghibli-inspired",
    src: "/samples/ghibli-landscape.jpg",
    prompt: "Transform this photograph into a whimsical, hand-painted Japanese animated fantasy illustration, with lush scenery, warm lighting and a dreamy atmosphere.",
    aspect: "landscape",
  },
  {
    id: "portrait",
    title: "Cinematic portrait",
    category: "Portrait",
    src: "/samples/cinematic-portrait.jpg",
    prompt: "Cinematic photorealistic portrait, dramatic side lighting, shallow depth of field, teal and amber color grading.",
    aspect: "portrait",
  },
  {
    id: "retro",
    title: "Boardwalk memories",
    category: "Retro 1990s",
    src: "/samples/retro-90s.jpg",
    prompt: "Make this image look like a 90s photograph: faded warm colors, film grain, light leaks.",
    aspect: "landscape",
  },
  {
    id: "city",
    title: "Sunset metropolis",
    category: "Futuristic city",
    src: "/samples/futuristic-city.jpg",
    prompt: "Create a cinematic photograph of a futuristic city at sunset, ultra-detailed architecture, dramatic lighting.",
    aspect: "landscape",
  },
  {
    id: "product",
    title: "Perfume bottle, studio",
    category: "Product",
    src: "/samples/product-photo.jpg",
    prompt: "Premium product photograph of a minimalist ceramic perfume bottle on a soft stone pedestal, studio lighting.",
    aspect: "square",
  },
  {
    id: "logo",
    title: "Minimal flame mark",
    category: "Logo",
    src: "/samples/logo-minimal.jpg",
    prompt: "Minimalist logo mark: a single abstract geometric flame built from two overlapping arcs, flat vector style.",
    aspect: "square",
  },
  {
    id: "poster",
    title: "Coffee campaign poster",
    category: "Poster",
    src: "/samples/ad-poster.jpg",
    prompt: "Creative advertising poster for a coffee brand, bold minimalist composition, warm orange and cream palette.",
    aspect: "portrait",
  },
  {
    id: "digital",
    title: "Crystal castle",
    category: "Digital art",
    src: "/samples/digital-fantasy.jpg",
    prompt: "Digital fantasy illustration of a lone knight before a glowing crystal castle floating above misty mountains.",
    aspect: "portrait",
  },
];

export const SAMPLE_CATEGORIES = Array.from(new Set(SAMPLES.map((s) => s.category)));
