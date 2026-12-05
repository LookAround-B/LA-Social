import type { MediaKind, Prisma } from "@prisma/client";
import { VStack } from "@astryxdesign/core/VStack";
import { db } from "@/lib/db";
import { can, getAppContext } from "@/lib/access";
import { blobEnabled } from "@/lib/media";
import { PageHeader } from "@/components/ui";
import { MediaLibrary, type MediaRow } from "@/components/media/media-library";

export const metadata = { title: "Media library" };

const KINDS: MediaKind[] = ["IMAGE", "VIDEO", "PDF"];

export default async function MediaPage({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string; folder?: string }> }) {
  const ctx = await getAppContext();
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const kind = KINDS.includes(sp.kind as MediaKind) ? (sp.kind as MediaKind) : null;
  const folder = sp.folder ?? null;

  const where: Prisma.MediaAssetWhereInput = {
    brandId: { in: ctx.scopeIds },
    status: "READY",
    ...(kind ? { kind } : {}),
    ...(folder ? { folderId: folder } : {}),
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { tags: { has: q.toLowerCase() } }] } : {}),
  };
  const [assets, folders] = await Promise.all([
    db.mediaAsset.findMany({
      where,
      include: { brand: true, uploadedBy: true, folder: true, usages: { include: { post: { select: { id: true, title: true, status: true } } } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.mediaFolder.findMany({ where: { brandId: { in: ctx.scopeIds } }, include: { brand: true, _count: { select: { assets: { where: { status: "READY" } } } } }, orderBy: { name: "asc" } }),
  ]);

  const rows: MediaRow[] = assets.map((a) => ({
    id: a.id,
    name: a.name,
    url: a.url,
    kind: a.kind,
    mime: a.mime,
    size: a.size,
    width: a.width,
    height: a.height,
    durationSec: a.durationSec,
    tags: a.tags,
    createdAt: a.createdAt.toISOString(),
    brandId: a.brandId,
    brandName: a.brand.name,
    brandColor: a.brand.color,
    uploader: a.uploadedBy.name,
    folderId: a.folderId,
    canEdit: can(ctx.brands.find((b) => b.id === a.brandId)?.role, "media.edit"),
    usages: [...new Map(a.usages.map((u) => [u.post.id, { id: u.post.id, title: u.post.title, status: u.post.status }])).values()],
  }));

  const uploadBrands = ctx.brands.filter((b) => ctx.scopeIds.includes(b.id) && can(b.role, "media.edit")).map((b) => ({ id: b.id, name: b.name }));

  return (
    <VStack gap={6}>
      <PageHeader title="Media library" subtitle={`${ctx.brand ? ctx.brand.name : "All brands"} · shared images, videos and documents, reusable in any post.`} />
      <MediaLibrary
        rows={rows}
        folders={folders.map((f) => ({ id: f.id, name: f.name, brandId: f.brandId, brandName: f.brand.name, count: f._count.assets }))}
        uploadBrands={uploadBrands}
        blob={blobEnabled()}
        filters={{ q, kind, folder }}
        showBrand={!ctx.brand}
      />
    </VStack>
  );
}
