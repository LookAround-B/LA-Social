"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import type { Platform } from "@prisma/client";
import { reschedulePost } from "@/actions/posts";
import { toast } from "@/lib/toast";
import { TONES, type Tone } from "@/lib/status";
import { PlatformIcon, cn } from "@/components/ui";

export type CalendarItem = {
  id: string;
  title: string;
  day: string;
  time: string;
  sortKey: number;
  brandColor: string;
  brandName: string;
  platforms: Platform[];
  tone: Tone;
  statusLabel: string;
  draggable: boolean;
  attention: boolean;
};

export type CalendarDay = { key: string; label: number; inMonth: boolean; isToday: boolean; isPast: boolean };

export function CalendarGrid({ days, items, canCreate, tall }: { days: CalendarDay[]; items: CalendarItem[]; canCreate: boolean; tall: boolean }) {
  const router = useRouter();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const byDay = new Map<string, CalendarItem[]>();
  for (const i of items) byDay.set(i.day, [...(byDay.get(i.day) ?? []), i]);

  const drop = (day: string) => {
    const id = dragging;
    setDragging(null);
    setOver(null);
    const item = items.find((i) => i.id === id);
    if (!item || item.day === day) return;
    start(async () => {
      const r = await reschedulePost(item.id, day);
      if (!r.ok) toast(r.error, false);
      else {
        toast(r.message ?? "Rescheduled.");
        router.refresh();
      }
    });
  };

  return (
    <div className={cn("grid grid-cols-7", pending && "opacity-70")}>
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
        <div key={d} className="list-head px-3 py-2.5 text-center">
          {d}
        </div>
      ))}
      {days.map((d) => {
        const list = (byDay.get(d.key) ?? []).sort((a, b) => a.sortKey - b.sortKey);
        const droppable = !!dragging && !d.isPast;
        return (
          <div
            key={d.key}
            onDragOver={(e) => {
              if (!droppable) return;
              e.preventDefault();
              setOver(d.key);
            }}
            onDragLeave={() => setOver((o) => (o === d.key ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              if (droppable) drop(d.key);
            }}
            className={cn(
              "group relative min-w-0 border-b border-r border-line-soft p-1.5 transition-colors [&:nth-child(7n)]:border-r-0",
              tall ? "min-h-[420px]" : "min-h-[124px]",
              !d.inMonth && "bg-surface-alt/70",
              over === d.key && "bg-primary-soft",
            )}
          >
            <div className="mb-1 flex items-center justify-between px-1">
              <span className={cn("flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12px] font-semibold", d.isToday ? "bg-gradient-brand text-white" : d.inMonth ? "text-ink" : "text-muted")}>{d.label}</span>
              {canCreate && !d.isPast && (
                <Link href={`/posts/new?date=${d.key}`} className="rounded-md p-0.5 text-muted opacity-0 transition hover:bg-primary-soft hover:text-primary focus:opacity-100 group-hover:opacity-100" aria-label={`New post on ${d.key}`}>
                  <Plus size={14} />
                </Link>
              )}
            </div>
            <div className="space-y-1">
              {list.map((i) => {
                const t = TONES[i.tone];
                return (
                  <Link
                    key={i.id}
                    href={`/posts/${i.id}`}
                    draggable={i.draggable}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      setDragging(i.id);
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setOver(null);
                    }}
                    title={`${i.title} · ${i.brandName} · ${i.statusLabel}${i.draggable ? " · drag to move" : ""}`}
                    className={cn(
                      "block rounded-[9px] border px-2 py-1.5 text-[11.5px] leading-tight transition hover:-translate-y-px hover:shadow-[0_6px_14px_rgba(30,40,90,.10)]",
                      i.attention ? "border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30" : "border-line bg-surface",
                      i.draggable && "cursor-grab active:cursor-grabbing",
                      dragging === i.id && "opacity-40",
                    )}
                    style={{ borderLeft: `3px solid ${i.attention ? "#DC2626" : t.dot}` }}
                  >
                    <div className="flex items-center gap-1 text-[10.5px] font-semibold text-muted">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: i.brandColor }} />
                      {i.time}
                      <span className="ml-auto flex gap-0.5">
                        {i.platforms.map((p, n) => (
                          <PlatformIcon key={n} platform={p} size={13} />
                        ))}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate font-semibold text-ink">{i.title}</div>
                    {(i.attention || tall) && <div className="mt-0.5 truncate text-[10.5px]" style={{ color: i.attention ? "#B91C1C" : t.ink }}>{i.statusLabel}</div>}
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
