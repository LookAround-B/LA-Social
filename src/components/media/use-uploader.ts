"use client";

import { useCallback, useState } from "react";
import { upload } from "@vercel/blob/client";
import { registerBlobAsset, type LibraryAsset } from "@/actions/media";
import { ACCEPTED_MIME, UPLOAD_LIMITS, fmtBytes, kindForMime } from "@/lib/media";

export type UploadItem = { id: string; name: string; progress: number; error?: string; done?: boolean };

/** Reads dimensions/duration in the browser so the editor can validate instantly. */
async function readMeta(file: File): Promise<{ width: number | null; height: number | null; durationSec: number | null }> {
  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith("image/")) {
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = url;
      });
      return { width: img.naturalWidth, height: img.naturalHeight, durationSec: null };
    }
    if (file.type.startsWith("video/")) {
      const v = document.createElement("video");
      v.preload = "metadata";
      await new Promise((res, rej) => {
        v.onloadedmetadata = res;
        v.onerror = rej;
        v.src = url;
      });
      return { width: v.videoWidth || null, height: v.videoHeight || null, durationSec: Number.isFinite(v.duration) ? v.duration : null };
    }
  } catch {
    // Unreadable metadata isn't fatal; the editor warns and the server re-checks.
  } finally {
    URL.revokeObjectURL(url);
  }
  return { width: null, height: null, durationSec: null };
}

export function useUploader({ brandId, blob, folderId = null, onUploaded }: { brandId: string; blob: boolean; folderId?: string | null; onUploaded: (a: LibraryAsset) => void }) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const patch = (id: string, p: Partial<UploadItem>) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...p } : i)));

  const uploadFiles = useCallback(
    async (files: FileList | File[]) => {
      for (const file of Array.from(files)) {
        const id = `${file.name}-${file.size}-${Date.now()}`;
        setItems((list) => [...list, { id, name: file.name, progress: 0 }]);
        const kind = kindForMime(file.type);
        if (!ACCEPTED_MIME.includes(file.type) || kind === "OTHER") {
          patch(id, { error: "Not a supported image, video or PDF." });
          continue;
        }
        if (file.size > UPLOAD_LIMITS[kind]) {
          patch(id, { error: `Too large (max ${fmtBytes(UPLOAD_LIMITS[kind])}).` });
          continue;
        }
        const meta = await readMeta(file);
        try {
          let asset: LibraryAsset;
          if (blob) {
            const safe = file.name.replace(/[^\w.\-]+/g, "_").slice(-80);
            const res = await upload(`brands/${brandId}/${safe}`, file, {
              access: "public",
              handleUploadUrl: "/api/media/blob",
              clientPayload: JSON.stringify({ brandId }),
              multipart: file.size > 50 * 1024 * 1024,
              onUploadProgress: (e) => patch(id, { progress: Math.round(e.percentage) }),
            });
            const reg = await registerBlobAsset({ brandId, url: res.url, pathname: res.pathname, name: file.name, size: file.size, folderId, ...meta });
            if (!reg.ok) throw new Error(reg.error);
            asset = reg.data!;
          } else {
            const form = new FormData();
            form.set("file", file);
            form.set("brandId", brandId);
            if (folderId) form.set("folderId", folderId);
            for (const [k, v] of Object.entries(meta)) if (v != null) form.set(k, String(v));
            asset = await new Promise<LibraryAsset>((resolve, reject) => {
              const xhr = new XMLHttpRequest();
              xhr.open("POST", "/api/media/local");
              xhr.upload.onprogress = (e) => e.lengthComputable && patch(id, { progress: Math.round((e.loaded / e.total) * 100) });
              xhr.onload = () => {
                const body = JSON.parse(xhr.responseText || "{}");
                if (xhr.status >= 300) reject(new Error(body.error ?? "Upload failed."));
                else resolve({ ...body.asset, createdAt: body.asset.createdAt });
              };
              xhr.onerror = () => reject(new Error("Network error."));
              xhr.send(form);
            });
          }
          patch(id, { progress: 100, done: true });
          onUploaded(asset);
          setTimeout(() => setItems((list) => list.filter((i) => i.id !== id)), 1500);
        } catch (err) {
          patch(id, { error: err instanceof Error ? err.message : "Upload failed." });
        }
      }
    },
    [brandId, blob, folderId, onUploaded],
  );

  const dismiss = (id: string) => setItems((list) => list.filter((i) => i.id !== id));
  return { items, uploadFiles, dismiss };
}
