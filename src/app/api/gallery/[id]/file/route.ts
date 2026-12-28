import { getCurrentUser } from "@/lib/auth";
import { getCreation, getCreationFile } from "@/lib/creations";
import { AppError, UUID_RE, jsonError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/gallery/{id}/file[?download=1] — streams the owner's stored image bytes. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser();
    if (!user) throw new AppError("Authentication required.", 401);
    if (!UUID_RE.test(id)) throw new AppError("Invalid image id.", 400);
    const row = await getCreation(id, user.id);
    if (!row) throw new AppError("Image not found.", 404);

    const file = await getCreationFile(row);
    if (!file) throw new AppError("Image file is missing from storage.", 404);
    if ("redirect" in file) {
      return Response.redirect(file.redirect, 302);
    }

    const download = new URL(req.url).searchParams.get("download") === "1";
    const headers: Record<string, string> = {
      "Content-Type": file.mime,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    };
    if (download) {
      headers["Content-Disposition"] = `attachment; filename="pixelsgen-${row.id.slice(0, 8)}.png"`;
    }
    return new Response(new Uint8Array(file.bytes), { headers });
  } catch (err) {
    return jsonError(err);
  }
}
