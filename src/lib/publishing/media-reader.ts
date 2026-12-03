import { openAsBlob } from "node:fs";
import { join, normalize } from "node:path";
import type { MediaAsset } from "@prisma/client";
import { PlatformError, call } from "../platform-api/http";

// Gets an asset's bytes to a platform without holding a whole video in memory.

const LOCAL_ROOT = join(process.cwd(), ".uploads");

/** A URL the platform itself can fetch, or null (local development files aren't reachable from outside). */
export function publicUrl(asset: Pick<MediaAsset, "url">): string | null {
  return /^https:\/\//.test(asset.url) ? asset.url : null;
}

function localPath(asset: MediaAsset): string {
  const path = normalize(join(LOCAL_ROOT, asset.storageKey.replace(/^local\//, "")));
  if (!asset.storageKey.startsWith("local/") || !path.startsWith(LOCAL_ROOT)) {
    throw new PlatformError("VALIDATION", `${asset.name} can't be published — it's a demo file, not an upload.`);
  }
  return path;
}

/** The whole file. Local files are read lazily from disk. */
export async function readBlob(asset: MediaAsset): Promise<Blob> {
  const url = publicUrl(asset);
  if (!url) {
    try {
      return await openAsBlob(localPath(asset), { type: asset.mime });
    } catch (err) {
      if (err instanceof PlatformError) throw err;
      throw new PlatformError("VALIDATION", `${asset.name} is missing from storage.`);
    }
  }
  const res = await call(url, { timeoutMs: 120_000 });
  if (!res.ok) throw new PlatformError(res.status >= 500 ? "TRANSIENT" : "VALIDATION", `${asset.name} couldn't be read from storage.`);
  return res.blob();
}

/** Bytes `start` to `end` inclusive. */
export async function readRange(asset: MediaAsset, start: number, end: number): Promise<Blob> {
  const url = publicUrl(asset);
  if (!url) return (await readBlob(asset)).slice(start, end + 1);
  const res = await call(url, { headers: { Range: `bytes=${start}-${end}` }, timeoutMs: 60_000 });
  if (res.status !== 206) throw new PlatformError(res.status >= 500 ? "TRANSIENT" : "VALIDATION", `${asset.name} couldn't be read from storage.`);
  return res.blob();
}
