import { join } from "node:path";
import { db } from "./db";
import { audit } from "./audit";
import { kindForMime } from "./media";

/** Where local-dev uploads live (only used without BLOB_READ_WRITE_TOKEN). */
export const LOCAL_ROOT = join(process.cwd(), ".uploads");

export async function createAsset(a: {
  brandId: string;
  userId: string;
  name: string;
  mime: string;
  size: number;
  storageKey: string;
  url: string;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  folderId: string | null;
}) {
  if (a.folderId) {
    const folder = await db.mediaFolder.findFirst({ where: { id: a.folderId, brandId: a.brandId } });
    if (!folder) a.folderId = null;
  }
  const asset = await db.mediaAsset.create({
    data: {
      brandId: a.brandId,
      folderId: a.folderId,
      name: a.name.slice(0, 200),
      mime: a.mime,
      kind: kindForMime(a.mime),
      size: a.size,
      width: a.width ? Math.round(a.width) : null,
      height: a.height ? Math.round(a.height) : null,
      durationSec: a.durationSec,
      storageKey: a.storageKey,
      url: a.url,
      uploadedById: a.userId,
      // Malware scanning (MED-04) needs a scanning service; until one is wired
      // in, files are type-checked by content and size-limited, then marked ready.
      status: "READY",
    },
  });
  await audit({ actorId: a.userId, action: "media.upload", brandId: a.brandId, targetType: "media", targetId: asset.id, metadata: { name: asset.name, size: asset.size } });
  return asset;
}
