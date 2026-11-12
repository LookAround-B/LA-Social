"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { FileText, Folder, FolderPlus, Images, Play, Search, Trash2, Upload, X } from "lucide-react";
import type { MediaKind, PostStatus } from "@prisma/client";
import { createFolder, deleteAsset, updateAsset } from "@/actions/media";
import { ACCEPT_ATTR, fmtBytes } from "@/lib/media";
import { POST_STATUS } from "@/lib/status";
import { toast } from "@/lib/toast";
import { BrandDot, EmptyState, StatusPill, cn } from "@/components/ui";
import { useUploader } from "./use-uploader";
import { UploadList } from "./upload-list";

export type MediaRow = {
  id: string;
  name: string;
  url: string;
  kind: MediaKind;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  tags: string[];
  createdAt: string;
  brandId: string;
  brandName: string;
  brandColor: string;
  uploader: string;
  folderId: string | null;
  canEdit: boolean;
  usages: { id: string; title: string; status: PostStatus }[];
};

type FolderRow = { id: string; name: string; brandId: string; brandName: string; count: number };

export function MediaLibrary({
  rows,
  folders,
  uploadBrands,
  blob,
  filters,
  showBrand,
}: {
  rows: MediaRow[];
  folders: FolderRow[];
  uploadBrands: { id: string; name: string }[];
  blob: boolean;
  filters: { q: string; kind: MediaKind | null; folder: string | null };
  showBrand: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null);
  const [uploadBrand, setUploadBrand] = useState(uploadBrands[0]?.id ?? "");
  const [dragOver, setDragOver] = useState(false);
  const onUploaded = useCallback(() => router.refresh(), [router]);
  const currentFolder = folders.find((f) => f.id === filters.folder);
  const { items, uploadFiles, dismiss } = useUploader({
    brandId: uploadBrand,
    blob,
    folderId: currentFolder && currentFolder.brandId === uploadBrand ? currentFolder.id : null,
    onUploaded,
  });
  const sel = rows.find((r) => r.id === selected) ?? null;

  const href = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { q: filters.q || null, kind: filters.kind, folder: filters.folder, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/media?${s}` : "/media";
  };

  return (
    <div className="grid grid-cols-1 gap-[18px] lg:grid-cols-[220px_1fr]">
      <aside className="space-y-4">
        <div className="card p-2">
          <Link href={href({ folder: null })} className="nav-link" data-active={!filters.folder}>
            <Images size={16} /> All media
          </Link>
          {folders.map((f) => (
            <Link key={f.id} href={href({ folder: f.id })} className="nav-link" data-active={filters.folder === f.id}>
              <Folder size={16} />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="text-[11px] text-muted">{f.count}</span>
            </Link>
          ))}
          {uploadBrand && <NewFolder brandId={uploadBrand} />}
        </div>
        <div className="card p-2">
          {([null, "IMAGE", "VIDEO", "PDF"] as const).map((k) => (
            <Link key={k ?? "all"} href={href({ kind: k })} className="nav-link" data-active={filters.kind === k}>
              {k === null ? "All types" : k === "IMAGE" ? "Images" : k === "VIDEO" ? "Videos" : "Documents"}
            </Link>
          ))}
        </div>
      </aside>

      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <form action="/media" className="relative min-w-[220px] flex-1">
            {filters.kind && <input type="hidden" name="kind" value={filters.kind} />}
            {filters.folder && <input type="hidden" name="folder" value={filters.folder} />}
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={filters.q} className="input pl-9" placeholder="Search by name or tag" />
          </form>
          {uploadBrands.length > 0 && (
            <>
              {uploadBrands.length > 1 && (
                <select className="select w-auto" value={uploadBrand} onChange={(e) => setUploadBrand(e.target.value)} aria-label="Upload to brand">
                  {uploadBrands.map((b) => (
                    <option key={b.id} value={b.id}>
                      Upload to {b.name}
                    </option>
                  ))}
                </select>
              )}
              <label className="btn btn-primary cursor-pointer">
                <Upload size={15} /> Upload
                <input type="file" className="hidden" multiple accept={ACCEPT_ATTR} onChange={(e) => e.target.files && uploadFiles(e.target.files)} />
              </label>
            </>
          )}
        </div>

        <UploadList items={items} onDismiss={dismiss} />

        <div
          className={cn("card min-h-[320px] p-4 transition", dragOver && "ring-2 ring-primary-line")}
          onDragOver={(e) => {
            if (!uploadBrand || !e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (uploadBrand && e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files);
          }}
        >
          {rows.length === 0 ? (
            <EmptyState
              icon={<Images size={22} />}
              title={filters.q || filters.kind || filters.folder ? "Nothing matches" : "No media yet"}
              body={uploadBrands.length ? "Drop files here or use Upload. Large videos go straight to storage, so size isn't a problem." : undefined}
            />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {rows.map((r) => (
                <button key={r.id} onClick={() => setSelected(r.id)} className={cn("overflow-hidden rounded-[14px] border text-left transition hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(30,40,90,.10)]", selected === r.id ? "border-primary ring-2 ring-primary-line" : "border-line")}>
                  <Thumb row={r} />
                  <div className="px-2.5 py-2">
                    <div className="truncate text-[12px] font-semibold">{r.name}</div>
                    <div className="mt-0.5 flex items-center gap-1 truncate text-[10.5px] text-muted">
                      {showBrand && (
                        <>
                          <BrandDot color={r.brandColor} size={6} /> {r.brandName} ·
                        </>
                      )}
                      {fmtBytes(r.size)}
                      {r.usages.length > 0 && ` · used ${r.usages.length}×`}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {sel && <Details key={sel.id} row={sel} folders={folders.filter((f) => f.brandId === sel.brandId)} onClose={() => setSelected(null)} />}
    </div>
  );
}

function Thumb({ row }: { row: MediaRow }) {
  return (
    <div className="relative aspect-square bg-surface-alt">
      {row.kind === "IMAGE" ? (
        // eslint-disable-next-line @next/next/no-img-element -- user media preview
        <img src={row.url} alt="" className="h-full w-full object-cover" loading="lazy" />
      ) : row.kind === "VIDEO" ? (
        <div className="relative flex h-full items-center justify-center bg-[#13152B]">
          <video src={row.url} muted preload="metadata" className="absolute inset-0 h-full w-full object-cover opacity-75" />
          <Play size={22} fill="white" className="relative text-white" />
          {row.durationSec ? <span className="absolute bottom-1.5 right-1.5 rounded bg-black/60 px-1.5 text-[10px] font-semibold text-white">{Math.round(row.durationSec)}s</span> : null}
        </div>
      ) : (
        <div className="flex h-full items-center justify-center text-muted">
          <FileText size={28} />
        </div>
      )}
    </div>
  );
}

function NewFolder({ brandId }: { brandId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="nav-link w-full text-primary">
        <FolderPlus size={16} /> New folder
      </button>
    );
  return (
    <form
      className="flex gap-1.5 p-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createFolder(brandId, name);
          if (!r.ok) toast(r.error, false);
          else {
            setName("");
            setOpen(false);
            router.refresh();
          }
        });
      }}
    >
      <input autoFocus className="input py-1.5 text-[13px]" value={name} onChange={(e) => setName(e.target.value)} placeholder="Folder name" disabled={pending} />
      <button className="btn btn-outline btn-sm" disabled={pending || !name.trim()}>
        Add
      </button>
    </form>
  );
}

function Details({ row, folders, onClose }: { row: MediaRow; folders: FolderRow[]; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(row.name);
  const [tags, setTags] = useState(row.tags.join(", "));
  const [folderId, setFolderId] = useState(row.folderId ?? "");
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await updateAsset(row.id, { name, tags: tags.split(","), folderId: folderId || null });
      if (!r.ok) toast(r.error, false);
      else {
        toast("Saved.");
        router.refresh();
      }
    });
  const remove = () => {
    if (!window.confirm(`Delete ${row.name}?`)) return;
    start(async () => {
      const r = await deleteAsset(row.id);
      if (!r.ok) toast(r.error, false);
      else {
        toast(r.message ?? "Deleted.");
        onClose();
        router.refresh();
      }
    });
  };

  return (
    <div className="fixed inset-0 z-[150] flex justify-end bg-[#0A0E1C]/30" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="view-enter flex h-full w-full max-w-[400px] flex-col overflow-y-auto border-l border-line bg-surface shadow-2xl">
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-bold">{row.name}</h2>
          <button onClick={onClose} className="btn btn-ghost btn-icon" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="space-y-4 p-5">
          <div className="overflow-hidden rounded-[14px] border border-line">
            {row.kind === "VIDEO" ? (
              <video src={row.url} controls className="max-h-[300px] w-full bg-black" />
            ) : row.kind === "IMAGE" ? (
              // eslint-disable-next-line @next/next/no-img-element -- user media preview
              <img src={row.url} alt="" className="max-h-[300px] w-full object-contain" />
            ) : (
              <a href={row.url} target="_blank" rel="noreferrer" className="flex h-32 items-center justify-center gap-2 text-[13px] font-semibold text-primary">
                <FileText size={20} /> Open document
              </a>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[12.5px]">
            <dt className="text-muted">Brand</dt>
            <dd className="flex items-center gap-1.5 font-medium">
              <BrandDot color={row.brandColor} size={7} /> {row.brandName}
            </dd>
            <dt className="text-muted">Type</dt>
            <dd className="font-medium">{row.mime}</dd>
            <dt className="text-muted">Size</dt>
            <dd className="font-medium">{fmtBytes(row.size)}</dd>
            {row.width && row.height && (
              <>
                <dt className="text-muted">Dimensions</dt>
                <dd className="font-medium">
                  {row.width}×{row.height}
                </dd>
              </>
            )}
            {row.durationSec != null && (
              <>
                <dt className="text-muted">Duration</dt>
                <dd className="font-medium">{row.durationSec.toFixed(1)}s</dd>
              </>
            )}
            <dt className="text-muted">Uploaded</dt>
            <dd className="font-medium">
              {new Date(row.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} · {row.uploader}
            </dd>
          </dl>

          {row.canEdit && (
            <div className="space-y-3 border-t border-line-soft pt-4">
              <div>
                <label className="label" htmlFor="m-name">Name</label>
                <input id="m-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="m-tags">Tags</label>
                <input id="m-tags" className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="monsoon, campaign" />
              </div>
              <div>
                <label className="label" htmlFor="m-folder">Folder</label>
                <select id="m-folder" className="select" value={folderId} onChange={(e) => setFolderId(e.target.value)}>
                  <option value="">No folder</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <button onClick={save} disabled={pending} className="btn btn-primary w-full">
                Save
              </button>
            </div>
          )}

          <div className="border-t border-line-soft pt-4">
            <div className="eyebrow mb-2">Used in</div>
            {row.usages.length === 0 ? (
              <p className="text-[12.5px] text-muted">Not used in any post yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {row.usages.map((u) => (
                  <li key={u.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                    <Link href={`/posts/${u.id}`} className="truncate font-medium hover:text-primary">
                      {u.title}
                    </Link>
                    <StatusPill status={POST_STATUS[u.status]} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          {row.canEdit && (
            <button onClick={remove} disabled={pending} className="btn btn-danger w-full">
              <Trash2 size={15} /> Delete
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
