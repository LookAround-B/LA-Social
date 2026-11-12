"use server";

import { revalidatePath } from "next/cache";
import { del } from "@vercel/blob";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { db } from "@/lib/db";
import { AccessError, getAppContext, requireBrand } from "@/lib/access";
import { audit } from "@/lib/audit";
import { kindForMime, sniffMime, UPLOAD_LIMITS } from "@/lib/media";
import { LOCAL_ROOT, createAsset } from "@/lib/media-server";
import type { ActionResult } from "./posts";

export type LibraryAsset = {
  id: string;
  name: string;
  url: string;
  kind: "IMAGE" | "VIDEO" | "PDF" | "OTHER";
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  tags: string[];
  createdAt: string;
};

function toLibrary(a: { id: string; name: string; url: string; kind: LibraryAsset["kind"]; mime: string; size: number; width: number | null; height: number | null; durationSec: number | null; tags: string[]; createdAt: Date }): LibraryAsset {
  return { ...a, createdAt: a.createdAt.toISOString() };
}

async function safely<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AccessError) return { ok: false, error: err.message };
    console.error(err);
    return { ok: false, error: "That didn't work. Try again." };
  }
}

const RegisterInput = z.object({
  brandId: z.string(),
  url: z.string().url(),
  pathname: z.string(),
  name: z.string().max(200),
  size: z.number().int().positive(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  durationSec: z.number().nullable(),
  folderId: z.string().nullable(),
});

/** Called by the browser after a direct-to-Blob upload. Re-checks the stored file before it becomes usable (MED-04). */
export async function registerBlobAsset(raw: z.infer<typeof RegisterInput>): Promise<ActionResult<LibraryAsset>> {
  return safely<LibraryAsset>(async () => {
    const input = RegisterInput.parse(raw);
    await requireBrand(input.brandId, "media.edit");
    const ctx = await getAppContext();
    const url = new URL(input.url);
    if (!url.hostname.endsWith(".blob.vercel-storage.com") || !input.pathname.startsWith(`brands/${input.brandId}/`)) {
      return { ok: false, error: "That upload didn't come from our storage." };
    }
    const head = await fetch(input.url, { headers: { Range: "bytes=0-31" } });
    const mime = sniffMime(new Uint8Array(await head.arrayBuffer()));
    if (!mime) {
      await del(input.url).catch(() => {});
      return { ok: false, error: `${input.name} isn't a supported image, video or PDF, so it was removed.` };
    }
    const kind = kindForMime(mime);
    if (kind === "OTHER" || input.size > UPLOAD_LIMITS[kind]) {
      await del(input.url).catch(() => {});
      return { ok: false, error: `${input.name} is too large.` };
    }
    const asset = await createAsset({
      brandId: input.brandId,
      userId: ctx.user.id,
      name: input.name,
      mime,
      size: input.size,
      storageKey: input.pathname,
      url: input.url,
      width: input.width,
      height: input.height,
      durationSec: input.durationSec,
      folderId: input.folderId,
    });
    revalidatePath("/media");
    return { ok: true, data: toLibrary(asset) };
  });
}

/** Library picker inside the post editor (MED-07). */
export async function listMedia(brandId: string, query = ""): Promise<ActionResult<LibraryAsset[]>> {
  return safely<LibraryAsset[]>(async () => {
    await requireBrand(brandId, "post.view");
    const q = query.trim();
    const assets = await db.mediaAsset.findMany({
      where: {
        brandId,
        status: "READY",
        ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { tags: { has: q.toLowerCase() } }] } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 120,
    });
    return { ok: true, data: assets.map(toLibrary) };
  });
}

export async function updateAsset(id: string, patch: { name?: string; tags?: string[]; folderId?: string | null }): Promise<ActionResult> {
  return safely(async () => {
    const asset = await db.mediaAsset.findUnique({ where: { id } });
    if (!asset) return { ok: false, error: "That file no longer exists." };
    await requireBrand(asset.brandId, "media.edit");
    if (patch.folderId) {
      const folder = await db.mediaFolder.findFirst({ where: { id: patch.folderId, brandId: asset.brandId } });
      if (!folder) return { ok: false, error: "That folder doesn't exist." };
    }
    await db.mediaAsset.update({
      where: { id },
      data: {
        name: patch.name?.trim().slice(0, 200) || undefined,
        tags: patch.tags?.map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 30),
        folderId: patch.folderId === undefined ? undefined : patch.folderId,
      },
    });
    revalidatePath("/media");
    return { ok: true, message: "Saved." };
  });
}

export async function createFolder(brandId: string, name: string): Promise<ActionResult> {
  return safely(async () => {
    await requireBrand(brandId, "media.edit");
    const clean = name.trim().slice(0, 60);
    if (!clean) return { ok: false, error: "Name the folder." };
    const exists = await db.mediaFolder.findFirst({ where: { brandId, name: clean } });
    if (exists) return { ok: false, error: "A folder with that name already exists." };
    await db.mediaFolder.create({ data: { brandId, name: clean } });
    revalidatePath("/media");
    return { ok: true, message: `Folder "${clean}" created.` };
  });
}

/** MED-06: refuses while the asset is attached to a post that hasn't finished publishing. */
export async function deleteAsset(id: string): Promise<ActionResult> {
  return safely(async () => {
    const ctx = await getAppContext();
    const asset = await db.mediaAsset.findUnique({ where: { id }, include: { usages: { include: { post: true } } } });
    if (!asset) return { ok: false, error: "That file no longer exists." };
    await requireBrand(asset.brandId, "media.edit");
    const active = asset.usages.filter((u) => u.post.status !== "COMPLETED");
    if (active.length) {
      const names = [...new Set(active.map((u) => `"${u.post.title}"`))].slice(0, 3).join(", ");
      return { ok: false, error: `It's attached to ${active.length === 1 ? "a post" : `${active.length} posts`} that haven't finished publishing (${names}). Remove it from those first.` };
    }
    if (asset.usages.length) {
      // Keep the record so published posts still show what went out; just hide it from the library.
      await db.mediaAsset.update({ where: { id }, data: { status: "REJECTED" } });
    } else {
      await db.mediaAsset.delete({ where: { id } });
      if (asset.storageKey.startsWith("local/")) await unlink(join(LOCAL_ROOT, asset.storageKey.slice(6))).catch(() => {});
      else if (asset.url.includes(".blob.vercel-storage.com")) await del(asset.url).catch(() => {});
    }
    await audit({ actorId: ctx.user.id, action: "media.delete", brandId: asset.brandId, targetType: "media", targetId: id, metadata: { name: asset.name } });
    revalidatePath("/media");
    return { ok: true, message: "Deleted." };
  });
}
