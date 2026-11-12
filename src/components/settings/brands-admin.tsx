"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Building2, ChevronDown, Plus } from "lucide-react";
import { createOrganisation, type BrandInputT } from "@/actions/admin";
import { toast } from "@/lib/toast";
import { BrandDot, Pill } from "@/components/ui";
import { BrandForm } from "./brand-form";

export type OrgRow = {
  id: string;
  name: string;
  description: string | null;
  canAddBrand: boolean;
  brands: { id: string; name: string; status: string; approvalRequired: boolean; accounts: number; posts: number; canEdit: boolean; canArchive: boolean; form: BrandInputT }[];
};

export function BrandsAdmin({ orgs, isSuperAdmin }: { orgs: OrgRow[]; isSuperAdmin: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);

  return (
    <div className="space-y-[18px]">
      {orgs.map((o) => (
        <section key={o.id} className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-6 py-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Building2 size={19} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[16px] font-bold">{o.name}</h2>
              {o.description && <p className="text-[12.5px] text-ink-2">{o.description}</p>}
            </div>
            {o.canAddBrand && (
              <button className="btn btn-outline btn-sm" onClick={() => setAdding(adding === o.id ? null : o.id)}>
                <Plus size={14} /> Add brand
              </button>
            )}
          </div>
          {adding === o.id && (
            <div className="border-b border-line bg-surface-alt px-6 py-5">
              <BrandForm mode="create" orgId={o.id} onDone={() => setAdding(null)} />
            </div>
          )}
          {o.brands.map((b) => (
            <div key={b.id} className="border-b border-line-soft last:border-b-0">
              <button className="flex w-full items-center gap-3 px-6 py-3.5 text-left hover:bg-surface-alt disabled:cursor-default" onClick={() => setOpen(open === b.id ? null : b.id)} disabled={!b.canEdit}>
                <BrandDot color={b.form.color} size={11} />
                <span className="min-w-0 flex-1">
                  <span className="text-[14px] font-semibold">{b.name}</span>
                  <span className="ml-2 text-[12px] text-muted">
                    {b.accounts} account{b.accounts === 1 ? "" : "s"} · {b.posts} post{b.posts === 1 ? "" : "s"} · {b.form.timezone}
                  </span>
                </span>
                {b.status === "ARCHIVED" ? <Pill tone="slate">Archived</Pill> : b.approvalRequired ? <Pill tone="amber">Approval on</Pill> : <Pill tone="green">No approval</Pill>}
                {b.canEdit && <ChevronDown size={16} className={`text-muted transition ${open === b.id ? "rotate-180" : ""}`} />}
              </button>
              {open === b.id && b.canEdit && (
                <div className="bg-surface-alt px-6 py-5">
                  <BrandForm mode="edit" brandId={b.id} initial={b.form} canArchive={b.canArchive && b.status !== "ARCHIVED"} onDone={() => setOpen(null)} />
                </div>
              )}
            </div>
          ))}
          {o.brands.length === 0 && <p className="px-6 py-5 text-[13px] text-muted">No brands yet.</p>}
        </section>
      ))}
      {isSuperAdmin && <NewOrg />}
    </div>
  );
}

function NewOrg() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [pending, start] = useTransition();
  if (!open)
    return (
      <button className="btn btn-outline" onClick={() => setOpen(true)}>
        <Plus size={15} /> New organisation
      </button>
    );
  return (
    <form
      className="card card-pad grid grid-cols-1 items-end gap-3 md:grid-cols-[1fr_2fr_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createOrganisation(name, desc);
          if (!r.ok) return toast(r.error, false);
          toast(r.message ?? "Created.");
          setOpen(false);
          setName("");
          setDesc("");
          router.refresh();
        });
      }}
    >
      <div>
        <label className="label">Organisation name</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
      </div>
      <div>
        <label className="label">Description</label>
        <input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} />
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={pending}>
          Create
        </button>
      </div>
    </form>
  );
}
