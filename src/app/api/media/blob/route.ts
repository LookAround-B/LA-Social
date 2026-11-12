import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { AccessError, requireBrand } from "@/lib/access";
import { ACCEPTED_MIME, UPLOAD_LIMITS } from "@/lib/media";

// Issues short-lived client tokens so the browser uploads straight to Vercel
// Blob — large video never passes through this function (MED-01; Vercel
// function bodies are capped at 4.5 MB). The asset row is created afterwards
// by registerAsset(), which re-checks the stored file.
export async function POST(request: Request) {
  const body = (await request.json()) as HandleUploadBody;
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const { brandId } = JSON.parse(clientPayload ?? "{}") as { brandId?: string };
        if (!brandId) throw new AccessError("Missing brand.");
        await requireBrand(brandId, "media.edit");
        if (!pathname.startsWith(`brands/${brandId}/`)) throw new AccessError("Uploads must go into the brand's folder.");
        return {
          allowedContentTypes: ACCEPTED_MIME,
          maximumSizeInBytes: UPLOAD_LIMITS.VIDEO,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ brandId }),
        };
      },
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload refused.";
    return NextResponse.json({ error: message }, { status: err instanceof AccessError ? 403 : 400 });
  }
}
