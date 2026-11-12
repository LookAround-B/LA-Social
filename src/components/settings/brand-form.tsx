"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { archiveBrand, createBrand, updateBrand, type BrandInputT } from "@/actions/admin";
import { TIMEZONES } from "@/lib/time";
import { toast } from "@/lib/toast";

const SWATCHES = ["#2563EB", "#4F46E5", "#7C3AED", "#0E9F6E", "#0E7490", "#D97706", "#DC2626", "#DB2777", "#13152B"];

export function BrandForm({
  mode,
  orgId,
  brandId,
  initial,
  canArchive,
  onDone,
}: {
  mode: "create" | "edit";
  orgId?: string;
  brandId?: string;
  initial?: BrandInputT;
  canArchive?: boolean;
  onDone?: () => void;
}) {
  const router = useRouter();
  const [v, setV] = useState<BrandInputT>(
    initial ?? { name: "", description: "", color: "#2563EB", timezone: "Asia/Kolkata", approvalRequired: false, allowSelfApproval: false, defaultHashtags: "", guidelines: "" },
  );
  const [pending, start] = useTransition();
  const set = (p: Partial<BrandInputT>) => setV((x) => ({ ...x, ...p }));

  const submit = () =>
    start(async () => {
      const r = mode === "create" ? await createBrand(orgId!, v) : await updateBrand(brandId!, v);
      if (!r.ok) return toast(r.error, false);
      toast(r.message ?? "Saved.");
      onDone?.();
      router.refresh();
    });

  return (
    <form
      className="grid grid-cols-1 gap-4 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div>
        <label className="label">Name</label>
        <input className="input" value={v.name} onChange={(e) => set({ name: e.target.value })} required maxLength={60} />
      </div>
      <div>
        <label className="label">Timezone</label>
        <select className="select" value={v.timezone} onChange={(e) => set({ timezone: e.target.value })}>
          {TIMEZONES.map((tz) => (
            <option key={tz} value={tz}>{tz}</option>
          ))}
        </select>
      </div>
      <div className="md:col-span-2">
        <label className="label">Description</label>
        <input className="input" value={v.description} onChange={(e) => set({ description: e.target.value })} maxLength={500} />
      </div>
      <div>
        <span className="label">Colour</span>
        <div className="flex flex-wrap items-center gap-2">
          {SWATCHES.map((c) => (
            <button key={c} type="button" onClick={() => set({ color: c })} className="h-7 w-7 rounded-full border-2 transition" style={{ background: c, borderColor: v.color.toLowerCase() === c.toLowerCase() ? "var(--ink)" : "transparent" }} aria-label={c} />
          ))}
          <input type="color" value={v.color} onChange={(e) => set({ color: e.target.value })} className="h-7 w-9 cursor-pointer rounded border border-line bg-transparent" aria-label="Custom colour" />
        </div>
      </div>
      <div>
        <label className="label">Default hashtags</label>
        <input className="input" value={v.defaultHashtags} onChange={(e) => set({ defaultHashtags: e.target.value })} placeholder="#GoLookAround #Travel" />
      </div>
      <label className="flex items-start gap-3 rounded-[12px] border border-line p-3 text-[13px]">
        <input type="checkbox" className="mt-1 h-4 w-4 accent-[#2563EB]" checked={v.approvalRequired} onChange={(e) => set({ approvalRequired: e.target.checked })} />
        <span>
          <span className="font-semibold">Require approval</span>
          <span className="block text-[12px] text-ink-2">Posts must be approved by an Admin before they can be scheduled (APR-01).</span>
        </span>
      </label>
      <label className="flex items-start gap-3 rounded-[12px] border border-line p-3 text-[13px]">
        <input type="checkbox" className="mt-1 h-4 w-4 accent-[#2563EB]" checked={v.allowSelfApproval} disabled={!v.approvalRequired} onChange={(e) => set({ allowSelfApproval: e.target.checked })} />
        <span>
          <span className="font-semibold">Allow self-approval</span>
          <span className="block text-[12px] text-ink-2">For small teams: an Admin may approve their own posts (APR-05).</span>
        </span>
      </label>
      <div className="md:col-span-2">
        <label className="label">Brand guidelines</label>
        <textarea className="textarea min-h-[110px]" value={v.guidelines} onChange={(e) => set({ guidelines: e.target.value })} placeholder="Tone of voice, words we use and avoid, emoji policy, mandatory disclaimers…" />
        <p className="hint">Shown inside the editor, and later given to the AI assistant as context (ORG-07).</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 md:col-span-2">
        <button className="btn btn-primary" disabled={pending}>
          {pending && <LoaderCircle size={14} className="animate-spin" />} {mode === "create" ? "Create brand" : "Save brand"}
        </button>
        {onDone && (
          <button type="button" className="btn btn-ghost" onClick={onDone}>
            Cancel
          </button>
        )}
        {mode === "edit" && canArchive && (
          <button
            type="button"
            className="btn btn-danger ml-auto"
            disabled={pending}
            onClick={() => {
              if (!window.confirm(`Archive ${v.name}? Publishing stops; history, analytics and audit records are kept.`)) return;
              start(async () => {
                const r = await archiveBrand(brandId!);
                if (!r.ok) return toast(r.error, false);
                toast(r.message ?? "Archived.");
                router.refresh();
              });
            }}
          >
            Archive brand
          </button>
        )}
      </div>
    </form>
  );
}
