import { readFile } from "node:fs/promises";
import { absolutePath, getCreation } from "@/lib/creations";
import { AppError, UUID_RE, jsonError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/gallery/{id}/file[?download=1] — serves the image bytes (optionally as an attachment). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!UUID_RE.test(id)) throw new AppError("Invalid image id.", 400);
    const row = await getCreation(id);
    if (!row) throw new AppError("Image not found.", 404);

    let bytes: Buffer;
    try {
      bytes = await readFile(absolutePath(row.filePath));
    } catch {
      throw new AppError("Image file is missing from storage.", 404);
    }

    const download = new URL(req.url).searchParams.get("download") === "1";
    const headers: Record<string, string> = {
      "Content-Type": row.mimeType,
      "Cache-Control": "private, max-age=3600",
    };
    if (download) {
      headers["Content-Disposition"] = `attachment; filename="pixelforge-${row.id.slice(0, 8)}.png"`;
    }
    return new Response(new Uint8Array(bytes), { headers });
  } catch (err) {
    return jsonError(err);
  }
}
