"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, LoaderCircle } from "lucide-react";
import type { Platform } from "@prisma/client";
import { addSandboxAccount } from "@/actions/accounts";
import { PLATFORMS, PLATFORM_ORDER } from "@/lib/platforms";
import { toast } from "@/lib/toast";

export function AddSandboxAccount({ brands }: { brands: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [brandId, setBrandId] = useState(brands[0]?.id ?? "");
  const [platform, setPlatform] = useState<Platform>("INSTAGRAM");
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <button className="btn btn-outline mt-4" onClick={() => setOpen(true)}>
        <FlaskConical size={15} /> Add a sandbox account
      </button>
    );
  }
  return (
    <form
      className="mt-4 grid grid-cols-1 items-end gap-3 rounded-[14px] border border-dashed border-line p-4 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1fr_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await addSandboxAccount({ brandId, platform, displayName: name, handle });
          if (!r.ok) toast(r.error, false);
          else {
            toast(r.message ?? "Added.");
            setName("");
            setHandle("");
            setOpen(false);
            router.refresh();
          }
        });
      }}
    >
      <div>
        <label className="label" htmlFor="sb-brand">Brand</label>
        <select id="sb-brand" className="select" value={brandId} onChange={(e) => setBrandId(e.target.value)}>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="sb-platform">Platform</label>
        <select id="sb-platform" className="select" value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
          {PLATFORM_ORDER.map((p) => (
            <option key={p} value={p}>{PLATFORMS[p].label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="sb-name">Account name</label>
        <input id="sb-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="GoLookAround" required />
      </div>
      <div>
        <label className="label" htmlFor="sb-handle">Handle <span className="font-normal text-muted">(optional)</span></label>
        <input id="sb-handle" className="input" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@golookaround" />
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
        <button className="btn btn-primary" disabled={pending || !name.trim()}>
          {pending && <LoaderCircle size={14} className="animate-spin" />} Add
        </button>
      </div>
    </form>
  );
}
