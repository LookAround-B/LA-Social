import type { MediaAsset, Prisma } from "@prisma/client";
import { db } from "./db";
import { can, type AppContext } from "./access";
import { tzLabel, utcToZonedInput } from "./time";
import type { LibraryAsset } from "@/actions/media";
import type { EditorBrand, EditorPost } from "@/components/editor/types";

export function toLibraryAsset(a: MediaAsset): LibraryAsset {
  return {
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
  };
}

/** Brands the user can create posts for, with their accounts and campaigns. */
export async function editorBrands(ctx: AppContext, onlyBrandId?: string): Promise<EditorBrand[]> {
  const ids = ctx.brands.filter((b) => can(b.role, "post.edit") && (!onlyBrandId || b.id === onlyBrandId)).map((b) => b.id);
  const brands = await db.brand.findMany({
    where: { id: { in: ids } },
    include: {
      accounts: { where: { status: { not: "DISCONNECTED" } }, orderBy: [{ platform: "asc" }, { displayName: "asc" }] },
      campaigns: { orderBy: { createdAt: "desc" }, take: 40 },
    },
    orderBy: { name: "asc" },
  });
  return brands.map((b) => ({
    id: b.id,
    name: b.name,
    color: b.color,
    timezone: b.timezone,
    tzLabel: tzLabel(b.timezone),
    approvalRequired: b.approvalRequired,
    guidelines: b.guidelines,
    defaultHashtags: b.defaultHashtags,
    accounts: b.accounts.map((a) => ({ id: a.id, platform: a.platform, displayName: a.displayName, handle: a.handle, status: a.status, isSimulated: a.isSimulated })),
    campaigns: b.campaigns.map((c) => c.name),
  }));
}

export const postEditorInclude = {
  brand: true,
  campaign: true,
  media: { include: { asset: true }, orderBy: { position: "asc" } },
  variants: { include: { account: true } },
} satisfies Prisma.PostInclude;

export type PostWithEditorData = Prisma.PostGetPayload<{ include: typeof postEditorInclude }>;

export function toEditorPost(p: PostWithEditorData): EditorPost {
  const tz = p.brand.timezone;
  const zoned = (d: Date | null) => (d ? utcToZonedInput(d, tz) : null);
  const scheduledAt = zoned(p.scheduledAt);
  return {
    id: p.id,
    version: p.version,
    brandId: p.brandId,
    title: p.title,
    contentType: p.contentType,
    baseCaption: p.baseCaption,
    linkUrl: p.linkUrl ?? "",
    campaign: p.campaign?.name ?? "",
    notes: p.notes ?? "",
    media: p.media.filter((m) => m.role === "media").map((m) => toLibraryAsset(m.asset)),
    thumbnail: p.media.find((m) => m.role === "thumbnail") ? toLibraryAsset(p.media.find((m) => m.role === "thumbnail")!.asset) : null,
    scheduledAt,
    status: p.status,
    variants: p.variants.map((v) => {
      const at = zoned(v.publishAt);
      return {
        accountId: v.accountId,
        format: v.format,
        caption: v.caption,
        title: v.title,
        description: v.description,
        tags: v.tags,
        visibility: (v.visibility as "public" | "unlisted" | "private" | null) ?? null,
        madeForKids: v.madeForKids,
        // Only keep a per-platform time if it differs from the post's.
        publishAt: at && at !== scheduledAt ? at : null,
        status: v.status,
      };
    }),
  };
}
