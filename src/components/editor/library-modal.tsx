"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Check, FileText, Play, Search, Upload, X } from "lucide-react";
import { listMedia, type LibraryAsset } from "@/actions/media";
import { ACCEPT_ATTR, fmtBytes } from "@/lib/media";
import { useUploader } from "@/components/media/use-uploader";
import { UploadList } from "@/components/media/upload-list";
import { cn } from "@/components/ui";

/** Pick existing assets from the brand's library, or upload new ones (MED-07). */
export function LibraryModal({
  brandId,
  blob,
  kind,
  multiple,
  initial,
  onClose,
  onDone,
}: {
  brandId: string;
  blob: boolean;
  kind: "IMAGE" | "VIDEO" | "ANY";
  multiple: boolean;
  initial: LibraryAsset[];
  onClose: () => void;
  onDone: (assets: LibraryAsset[]) => void;
}) {
  const [assets, setAssets] = useState<LibraryAsset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  // Whole assets, not ids, so picks survive a search that hides them.
  const [picked, setPicked] = useState<LibraryAsset[]>(initial);
  const pickedIds = picked.map((p) => p.id);
  const [loading, start] = useTransition();

  useEffect(() => {
    let live = true;
    start(async () => {
      const res = await listMedia(brandId, q);
      if (!live) return;
      if (res.ok) setAssets(res.data ?? []);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [brandId, q]);

  const { items, uploadFiles, dismiss } = useUploader({
    brandId,
    blob,
    onUploaded: (a) => {
      setAssets((list) => [a, ...(list ?? [])]);
      if (kind === "ANY" || a.kind === kind) setPicked((p) => (multiple ? [...p, a] : [a]));
    },
  });

  const visible = useMemo(() => (assets ?? []).filter((a) => kind === "ANY" || a.kind === kind), [assets, kind]);
  const toggle = (a: LibraryAsset) => setPicked((p) => (p.some((x) => x.id === a.id) ? p.filter((x) => x.id !== a.id) : multiple ? [...p, a] : [a]));

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-[#0A0E1C]/45 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal className="card flex max-h-[86vh] w-full max-w-[860px] flex-col overflow-hidden" style={{ boxShadow: "0 30px 70px rgba(10,14,28,.35)" }}>
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <h2 className="text-[16px] font-bold">{kind === "VIDEO" ? "Choose a video" : kind === "IMAGE" ? (multiple ? "Choose images" : "Choose an image") : "Choose media"}</h2>
          <button onClick={onClose} className="btn btn-ghost btn-icon ml-auto" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 border-b border-line-soft px-5 py-3">
          <div className="relative min-w-[200px] flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input pl-9" placeholder="Search by name or tag" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <label className="btn btn-outline cursor-pointer">
            <Upload size={15} /> Upload
            <input type="file" className="hidden" multiple accept={ACCEPT_ATTR} onChange={(e) => e.target.files && uploadFiles(e.target.files)} />
          </label>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          <UploadList items={items} onDismiss={dismiss} />
          {error && <p className="text-[13px] text-danger">{error}</p>}
          {!assets && !error && (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="skeleton aspect-square" />
              ))}
            </div>
          )}
          {assets && visible.length === 0 && (
            <p className="py-10 text-center text-[13px] text-muted">{loading ? "Searching…" : q ? "Nothing matches that search." : "No matching media in this brand's library yet. Upload some above."}</p>
          )}
          <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-5">
            {visible.map((a) => {
              const on = pickedIds.includes(a.id);
              return (
                <button key={a.id} onClick={() => toggle(a)} className={cn("group relative overflow-hidden rounded-[14px] border-2 text-left transition", on ? "border-primary" : "border-transparent hover:border-primary-line")}>
                  <div className="aspect-square bg-surface-alt">
                    {a.kind === "IMAGE" ? (
                      // eslint-disable-next-line @next/next/no-img-element -- user media preview
                      <img src={a.url} alt="" className="h-full w-full object-cover" />
                    ) : a.kind === "VIDEO" ? (
                      <div className="relative flex h-full items-center justify-center bg-[#13152B]">
                        <video src={a.url} muted preload="metadata" className="absolute inset-0 h-full w-full object-cover opacity-70" />
                        <Play size={22} fill="white" className="relative text-white" />
                      </div>
                    ) : (
                      <div className="flex h-full items-center justify-center text-muted">
                        <FileText size={26} />
                      </div>
                    )}
                  </div>
                  <div className="px-2 py-1.5">
                    <div className="truncate text-[11.5px] font-medium">{a.name}</div>
                    <div className="text-[10.5px] text-muted">
                      {a.width && a.height ? `${a.width}×${a.height} · ` : ""}
                      {a.durationSec ? `${Math.round(a.durationSec)}s · ` : ""}
                      {fmtBytes(a.size)}
                    </div>
                  </div>
                  {on && (
                    <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-white shadow">
                      {multiple ? pickedIds.indexOf(a.id) + 1 : <Check size={14} />}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3.5">
          <span className="text-[12.5px] text-muted">{picked.length} selected</span>
          <div className="flex gap-2">
            <button onClick={onClose} className="btn btn-outline">Cancel</button>
            <button
              onClick={() => onDone(picked)}
              className="btn btn-primary"
            >
              Use {picked.length > 1 ? `${picked.length} items` : "selection"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
