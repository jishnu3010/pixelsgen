import { AppError, jsonError, readJson, readText } from "@/lib/http";
import { interpretPrompt, type Route } from "@/lib/prompt";

export const runtime = "nodejs";

const ROUTES: Route[] = ["generate", "edit", "inpaint", "background-remove", "background-replace", "upscale"];

/** POST /api/interpret — JSON: { prompt, hasImage, hasMask, style } → task, style, preservation and routing. */
export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const prompt = readText(body.prompt, 2000);
    if (!prompt) throw new AppError("A prompt is required.", 400);
    const forcedRoute = ROUTES.find((r) => r === body.route);
    const interpretation = interpretPrompt(prompt, {
      hasImage: body.hasImage === true,
      hasMask: body.hasMask === true,
      forcedStyle: readText(body.style, 40),
      forcedRoute,
    });
    return Response.json(interpretation);
  } catch (err) {
    return jsonError(err);
  }
}
