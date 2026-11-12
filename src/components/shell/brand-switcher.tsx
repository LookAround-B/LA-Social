"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, ChevronDown, Layers } from "lucide-react";
import { switchBrand } from "@/actions/session";
import { BrandDot } from "@/components/ui";

export type SwitcherBrand = { id: string; name: string; color: string; org: string; role: string };

export function BrandSwitcher({ brands, currentId }: { brands: SwitcherBrand[]; currentId: string | null }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLDivElement>(null);
  const current = brands.find((b) => b.id === currentId) ?? null;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const pick = (id: string) => {
    setOpen(false);
    start(() => switchBrand(id));
  };

  const orgs = [...new Set(brands.map((b) => b.org))];

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="btn btn-outline min-w-0 max-w-[260px] justify-start gap-2.5 px-3"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={brands.length === 0}
      >
        {current ? <BrandDot color={current.color} size={10} /> : <Layers size={15} className="text-primary" />}
        <span className="truncate text-ink">{current ? current.name : brands.length ? "All brands" : "No brands yet"}</span>
        <ChevronDown size={15} className={pending ? "animate-pulse" : ""} />
      </button>
      {open && (
        <div role="listbox" className="card absolute left-0 top-[calc(100%+6px)] z-50 w-[280px] overflow-hidden p-1.5" style={{ boxShadow: "0 18px 40px rgba(20,25,55,.16)" }}>
          {brands.length > 1 && (
            <Option active={!current} onClick={() => pick("all")}>
              <Layers size={15} className="text-primary" />
              <span className="flex-1">All brands</span>
            </Option>
          )}
          {orgs.map((org) => (
            <div key={org}>
              <div className="eyebrow px-3 pb-1 pt-2.5">{org}</div>
              {brands
                .filter((b) => b.org === org)
                .map((b) => (
                  <Option key={b.id} active={current?.id === b.id} onClick={() => pick(b.id)}>
                    <BrandDot color={b.color} size={10} />
                    <span className="flex-1 truncate">{b.name}</span>
                    <span className="text-[11px] text-muted">{b.role}</span>
                  </Option>
                ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Option({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button role="option" aria-selected={active} onClick={onClick} className="flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-[13px] font-medium hover:bg-surface-alt">
      {children}
      {active && <Check size={15} className="text-primary" />}
    </button>
  );
}
