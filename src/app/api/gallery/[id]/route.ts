import { deleteCreation, getCreation, serializeCreation, setFavorite } from "@/lib/creations";
import { AppError, UUID_RE, jsonError, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

function checkId(id: string) {
  if (!UUID_RE.test(id)) throw new AppError("Invalid image id.", 400);
}

/** GET /api/gallery/{id} — image details. */
export async function GET(_req: Request, { params }: Ctx) {
  try {
    const { id } = await params;
    checkId(id);
    const row = await getCreation(id);
    if (!row) throw new AppError("Image not found.", 404);
    return Response.json(serializeCreation(row));
  } catch (err) {
    return jsonError(err);
  }
}

/** PATCH /api/gallery/{id} — JSON: { favorite: boolean }. */
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const { id } = await params;
    checkId(id);
    const body = await readJson(req);
    if (typeof body.favorite !== "boolean") throw new AppError("`favorite` must be a boolean.", 400);
    const row = await setFavorite(id, body.favorite);
    if (!row) throw new AppError("Image not found.", 404);
    return Response.json(serializeCreation(row));
  } catch (err) {
    return jsonError(err);
  }
}

/** DELETE /api/gallery/{id} — removes the record and its file. */
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const { id } = await params;
    checkId(id);
    const removed = await deleteCreation(id);
    if (!removed) throw new AppError("Image not found.", 404);
    return Response.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
