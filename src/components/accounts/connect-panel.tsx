"use client";

import { useState, useTransition } from "react";
import { LoaderCircle, PlugZap } from "lucide-react";
import type { Platform } from "@prisma/client";
import { startConnect } from "@/actions/connect";
import { toast } from "@/lib/toast";
import { PlatformIcon } from "@/components/ui";

export type ConnectOption = { provider: string; title: string; detail: string; platforms: Platform[]; ready: boolean; needs: string };

/** Sends the admin to the platform's own sign-in page (ACC-01). */
export function ConnectButton({ brandId, provider, children, className = "btn btn-primary btn-sm", disabled, title }: { brandId: string; provider: string; children: React.ReactNode; className?: string; disabled?: boolean; title?: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className={className}
      title={title}
      disabled={disabled || pending}
      onClick={() =>
        start(async () => {
          const r = await startConnect(brandId, provider);
          if (r && !r.ok) toast(r.error, false);
        })
      }
    >
      {pending ? <LoaderCircle size={13} className="animate-spin" /> : <PlugZap size={13} />} {children}
    </button>
  );
}

export function ConnectPanel({ brands, options }: { brands: { id: string; name: string }[]; options: ConnectOption[] }) {
  const [brandId, setBrandId] = useState(brands.length === 1 ? brands[0].id : "");
  return (
    <>
      <div className="mt-3 max-w-[320px]">
        <label className="label" htmlFor="connect-brand">For which brand?</label>
        <select id="connect-brand" className="select" value={brandId} onChange={(e) => setBrandId(e.target.value)}>
          {brands.length > 1 && <option value="">Choose a brand…</option>}
          {brands.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-3">
        {options.map((o) => (
          <div key={o.provider} className="flex flex-col rounded-[14px] border border-line p-4">
            <div className="flex items-center gap-2.5">
              <span className="flex gap-1">
                {o.platforms.map((p) => (
                  <PlatformIcon key={p} platform={p} size={30} />
                ))}
              </span>
              <span className="text-[13.5px] font-semibold">{o.title}</span>
            </div>
            <p className="mb-3 mt-2 flex-1 text-[12px] text-ink-2">{o.detail}</p>
            <ConnectButton brandId={brandId} provider={o.provider} className="btn btn-primary btn-sm w-full" disabled={!o.ready || !brandId} title={!o.ready ? o.needs : !brandId ? "Choose a brand first" : undefined}>
              Connect {o.title}
            </ConnectButton>
            {!o.ready && <p className="mt-1.5 text-[11px] text-muted">{o.needs}</p>}
          </div>
        ))}
      </div>
    </>
  );
}
