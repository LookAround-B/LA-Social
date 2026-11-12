import type { Platform } from "@prisma/client";
import type { ReactNode } from "react";
import { PLATFORMS } from "@/lib/platforms";
import { TONES, type Tone } from "@/lib/status";

export function cn(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[24px] font-bold tracking-[-0.6px]">{title}</h1>
        {subtitle && <p className="mt-1 text-[13.5px] text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

export function Pill({ tone, children, dot = true }: { tone: Tone; children: ReactNode; dot?: boolean }) {
  const t = TONES[tone];
  return (
    <span className="pill" style={{ background: t.bg, color: t.ink }}>
      {dot && <span className="h-1.5 w-1.5 rounded-full" style={{ background: t.dot }} />}
      {children}
    </span>
  );
}

export function StatusPill({ status }: { status: { label: string; tone: Tone } }) {
  return <Pill tone={status.tone}>{status.label}</Pill>;
}

/** Simple, recognisable platform marks (no brand icon fonts needed). */
export function PlatformIcon({ platform, size = 22 }: { platform: Platform; size?: number }) {
  const p = PLATFORMS[platform];
  const r = size * 0.28;
  const bg = platform === "INSTAGRAM" ? "linear-gradient(45deg,#F58529,#DD2A7B 50%,#8134AF)" : p.color;
  const s = size * 0.6;
  return (
    <span className="inline-flex shrink-0 items-center justify-center text-white" style={{ width: size, height: size, borderRadius: r, background: bg }} title={p.label} aria-label={p.label}>
      {platform === "INSTAGRAM" && (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" />
        </svg>
      )}
      {platform === "FACEBOOK" && <span style={{ fontSize: size * 0.68, fontWeight: 800, lineHeight: 1, marginTop: size * 0.12 }}>f</span>}
      {platform === "LINKEDIN" && <span style={{ fontSize: size * 0.48, fontWeight: 800, lineHeight: 1 }}>in</span>}
      {platform === "YOUTUBE" && (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="currentColor">
          <path d="M8 5.5v13l11-6.5z" />
        </svg>
      )}
    </span>
  );
}

export function BrandDot({ color, size = 9 }: { color: string; size?: number }) {
  return <span className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: color }} />;
}

export function Initials({ name, size = 34, color }: { name: string; size?: number; color?: string }) {
  const parts = name.trim().split(/\s+/);
  const initials = ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white"
      style={{ width: size, height: size, fontSize: size * 0.38, background: color ?? "linear-gradient(135deg,#3B82F6,#2563EB)" }}
    >
      {initials || "—"}
    </span>
  );
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">{icon}</div>}
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {body && <p className="mt-1 max-w-sm text-[13px] text-ink-2">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "blue", title, children }: { tone?: "blue" | "amber" | "red"; title?: string; children: ReactNode }) {
  const styles = {
    blue: "border-[#BFDBFE] bg-[#EFF6FF] text-[#1E40AF] dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200",
    amber: "border-[#FCE3BF] bg-[#FFF8EE] text-[#92400E] dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200",
    red: "border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200",
  }[tone];
  return (
    <div className={cn("rounded-[14px] border px-4 py-3 text-[13px] leading-relaxed", styles)}>
      {title && <div className="mb-0.5 font-semibold">{title}</div>}
      {children}
    </div>
  );
}

export function Stat({ label, value, note, icon, tint, ink }: { label: string; value: ReactNode; note?: ReactNode; icon: ReactNode; tint: string; ink: string }) {
  return (
    <div className="card card-pad card-hover">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: tint, color: ink }}>
        {icon}
      </div>
      <div className="mt-4 text-[28px] font-bold leading-none tracking-[-1px]">{value}</div>
      <div className="mt-1.5 text-[13px] font-medium text-ink-2">{label}</div>
      {note && <div className="mt-1.5 text-[11.5px] text-muted">{note}</div>}
    </div>
  );
}
