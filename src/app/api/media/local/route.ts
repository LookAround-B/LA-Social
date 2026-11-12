import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { AccessError, getAppContext, requireBrand } from "@/lib/access";
import { blobEnabled, kindForMime, sniffMime, UPLOAD_LIMITS } from "@/lib/media";
import { LOCAL_ROOT, createAsset } from "@/lib/media-server";

// Local-development upload path, used only when BLOB_READ_WRITE_TOKEN isn't
// set. Files land in ./.uploads and are served back through an authenticated
// route, so they're private like the PRD asks.

export async function POST(request: Request) {
  if (blobEnabled() || process.env.VERCEL) {
    return NextResponse.json({ error: "Local uploads are disabled here — use Blob uploads." }, { status: 404 });
  }
  try {
    const form = await request.formData();
    const file = form.get("file");
    const brandId = String(form.get("brandId") ?? "");
    if (!(file instanceof File)) return NextResponse.json({ error: "No file." }, { status: 400 });
    await requireBrand(brandId, "media.edit");
    const ctx = await getAppContext();

    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = sniffMime(bytes.slice(0, 32));
    if (!mime) return NextResponse.json({ error: `${file.name} isn't a supported image, video or PDF.` }, { status: 415 });
    const kind = kindForMime(mime);
    if (kind === "OTHER" || bytes.length > UPLOAD_LIMITS[kind]) return NextResponse.json({ error: `${file.name} is too large.` }, { status: 413 });

    const safeName = file.name.replace(/[^\w.\-]+/g, "_").slice(-80);
    const key = `${brandId}/${randomUUID()}-${safeName}`;
    await mkdir(join(LOCAL_ROOT, brandId), { recursive: true });
    await writeFile(join(LOCAL_ROOT, key), bytes);

    const asset = await createAsset({
      brandId,
      userId: ctx.user.id,
      name: file.name,
      mime,
      size: bytes.length,
      storageKey: `local/${key}`,
      url: `/api/media/local/${key}`,
      width: num(form.get("width")),
      height: num(form.get("height")),
      durationSec: num(form.get("durationSec")),
      folderId: (form.get("folderId") as string) || null,
    });
    return NextResponse.json({ asset });
  } catch (err) {
    if (err instanceof AccessError) return NextResponse.json({ error: err.message }, { status: 403 });
    console.error(err);
    return NextResponse.json({ error: "Upload failed." }, { status: 500 });
  }
}

function num(v: FormDataEntryValue | null) {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) ? n : null;
}
