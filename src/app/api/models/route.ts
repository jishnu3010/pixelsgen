import { getModelStatuses } from "@/lib/models";
import { isOpenAIConfigured } from "@/lib/providers";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/models — model registry with availability, reasons and provider configuration. */
export async function GET() {
  try {
    return Response.json({
      models: getModelStatuses(),
      providers: { openai: isOpenAIConfigured() },
    });
  } catch (err) {
    return jsonError(err);
  }
}
