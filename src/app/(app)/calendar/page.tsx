import Link from "next/link";
import type { Platform } from "@prisma/client";
import { ChevronLeft, ChevronRight, List, Plus } from "lucide-react";
import { db } from "@/lib/db";
import { requestNow } from "@/lib/request-time";
import { can, getAppContext } from "@/lib/access";
import { PLATFORMS, PLATFORM_ORDER } from "@/lib/platforms";
import { postDisplayStatus } from "@/lib/status";
import { DEFAULT_TZ, dayKey, fmtTime, tzLabel, zonedInputToUtc } from "@/lib/time";
import { PageHeader, PlatformIcon } from "@/components/ui";
import { CalendarGrid, type CalendarDay, type CalendarItem } from "@/components/calendar/calendar-grid";

export const metadata = { title: "Calendar" };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const LOCK_MS = 5 * 60_000;

// Calendar arithmetic on plain Y-M-D values (no timezone involved).
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const utcDate = (key: string) => new Date(`${key}T00:00:00Z`);
const addDays = (key: string, n: number) => ymd(new Date(utcDate(key).getTime() + n * 86_400_000));
const mondayOf = (key: string) => addDays(key, -((utcDate(key).getUTCDay() + 6) % 7));

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ view?: string; date?: string; platform?: string }> }) {
  const ctx = await getAppContext();
  const sp = await searchParams;
  const view = sp.view === "week" ? "week" : "month";
  const tz = ctx.brand?.timezone ?? DEFAULT_TZ;
  const today = dayKey(new Date(), tz);
  const anchor = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const platform = PLATFORM_ORDER.includes(sp.platform as Platform) ? (sp.platform as Platform) : null;

  let first: string, last: string, title: string, prev: string, next: string;
  const [y, m] = anchor.split("-").map(Number);
  if (view === "month") {
    const monthStart = `${y}-${String(m).padStart(2, "0")}-01`;
    const monthEnd = ymd(new Date(Date.UTC(y, m, 0)));
    first = mondayOf(monthStart);
    last = addDays(mondayOf(monthEnd), 6);
    title = `${MONTHS[m - 1]} ${y}`;
    prev = ymd(new Date(Date.UTC(y, m - 2, 1)));
    next = ymd(new Date(Date.UTC(y, m, 1)));
  } else {
    first = mondayOf(anchor);
    last = addDays(first, 6);
    const a = utcDate(first);
    const b = utcDate(last);
    title = `${a.getUTCDate()} ${MONTHS[a.getUTCMonth()].slice(0, 3)} – ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()].slice(0, 3)} ${b.getUTCFullYear()}`;
    prev = addDays(first, -7);
    next = addDays(first, 7);
  }

  const from = zonedInputToUtc(`${first}T00:00`, tz);
  const to = zonedInputToUtc(`${addDays(last, 1)}T00:00`, tz);
  const posts = await db.post.findMany({
    where: {
      brandId: { in: ctx.scopeIds },
      OR: [{ scheduledAt: { gte: from, lt: to } }, { variants: { some: { publishAt: { gte: from, lt: to } } } }],
      ...(platform ? { variants: { some: { account: { platform } } } } : {}),
    },
    include: { brand: true, variants: { include: { account: true } } },
  });

  const now = requestNow();
  const items: CalendarItem[] = posts.flatMap((p) => {
    const live = p.variants.filter((v) => v.status !== "CANCELLED");
    const when = p.scheduledAt ?? live.map((v) => v.publishAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
    if (!when) return [];
    const role = ctx.brands.find((b) => b.id === p.brandId)?.role;
    const finished = live.length > 0 && live.every((v) => ["PUBLISHED", "FAILED"].includes(v.status));
    const locked = live.some((v) => ["QUEUED", "PUBLISHING", "SUBMITTED"].includes(v.status) || (v.status === "SCHEDULED" && v.publishAt && v.publishAt.getTime() - now < LOCK_MS));
    const display = postDisplayStatus(p, p.variants);
    return [
      {
        id: p.id,
        title: p.title,
        day: dayKey(when, tz),
        time: fmtTime(when, tz),
        sortKey: when.getTime(),
        brandColor: p.brand.color,
        brandName: p.brand.name,
        platforms: live.map((v) => v.account.platform),
        tone: display.tone,
        statusLabel: display.label,
        draggable: can(role, "post.edit") && !finished && !locked && p.status !== "COMPLETED",
        attention: p.variants.some((v) => v.status === "FAILED" || v.status === "PAUSED"),
      },
    ];
  });

  const days: CalendarDay[] = [];
  for (let k = first; k <= last; k = addDays(k, 1)) {
    days.push({ key: k, label: utcDate(k).getUTCDate(), inMonth: view === "week" || Number(k.slice(5, 7)) === m, isToday: k === today, isPast: k < today });
  }
  const qs = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams({ view, date: anchor, ...(platform ? { platform } : {}) });
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    return `/calendar?${p.toString()}`;
  };
  const canCreate = ctx.brands.some((b) => can(b.role, "post.edit"));

  return (
    <>
      <PageHeader
        title="Calendar"
        subtitle={<>{ctx.brand ? ctx.brand.name : "All brands"} · times in {tzLabel(tz)}. Drag a post to another day to move it.</>}
        actions={
          <>
            <Link href="/posts" className="btn btn-outline">
              <List size={15} /> List
            </Link>
            {canCreate && (
              <Link href="/posts/new" className="btn btn-primary">
                <Plus size={16} /> New post
              </Link>
            )}
          </>
        }
      />
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="flex items-center gap-1">
            <Link href={qs({ date: prev })} className="btn btn-outline btn-icon h-9 w-9" aria-label="Previous">
              <ChevronLeft size={17} />
            </Link>
            <Link href={qs({ date: next })} className="btn btn-outline btn-icon h-9 w-9" aria-label="Next">
              <ChevronRight size={17} />
            </Link>
          </div>
          <h2 className="text-[17px] font-bold">{title}</h2>
          <Link href={qs({ date: today })} className="btn btn-ghost btn-sm">
            Today
          </Link>
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <div className="flex gap-1">
              {PLATFORM_ORDER.map((p) => (
                <Link key={p} href={qs({ platform: platform === p ? null : p })} title={`Only ${PLATFORMS[p].label}`} className={platform && platform !== p ? "opacity-35 transition hover:opacity-70" : "transition"}>
                  <PlatformIcon platform={p} size={26} />
                </Link>
              ))}
            </div>
            <div className="segmented">
              <Link href={qs({ view: "month" })} className="tab" data-active={view === "month"}>
                Month
              </Link>
              <Link href={qs({ view: "week" })} className="tab" data-active={view === "week"}>
                Week
              </Link>
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[760px]">
            <CalendarGrid days={days} items={items} canCreate={canCreate} tall={view === "week"} />
          </div>
        </div>
      </div>
    </>
  );
}
