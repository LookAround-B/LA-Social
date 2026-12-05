import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Link } from "@astryxdesign/core/Link";
import { Section } from "@astryxdesign/core/Section";
import { VStack } from "@astryxdesign/core/VStack";
import type { Platform } from "@prisma/client";
import { AppIcon } from "@/components/app-icon";
import { db } from "@/lib/db";
import { requestNow } from "@/lib/request-time";
import { can, getAppContext } from "@/lib/access";
import { PLATFORMS, PLATFORM_ORDER } from "@/lib/platforms";
import { postDisplayStatus } from "@/lib/status";
import { DEFAULT_TZ, dayKey, fmtTime, tzLabel, zonedInputToUtc } from "@/lib/time";
import { PageHeader, PlatformIcon } from "@/components/ui";
import { CalendarGrid, type CalendarDay, type CalendarItem } from "@/components/calendar/calendar-grid";
import { LinkTabs } from "@/components/link-tabs";
import { StackItem } from "@astryxdesign/core/Stack";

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
    <VStack gap={6}>
      <PageHeader
        title="Calendar"
        subtitle={<>{ctx.brand ? ctx.brand.name : "All brands"} · times in {tzLabel(tz)}. Drag a post to another day to move it.</>}
        actions={
          <>
            <Button href="/posts" label="List" icon={<AppIcon name="List" size="sm" />} />
            {canCreate && <Button href="/posts/new" variant="primary" label="New post" icon={<AppIcon name="Plus" size="sm" />} />}
          </>
        }
      />
      <Card padding={0}>
        <Section padding={3} dividers={["bottom"]}>
          <HStack gap={3} align="center" wrap="wrap">
            <HStack gap={1}>
              <IconButton href={qs({ date: prev })} size="sm" label="Previous" icon={<AppIcon name="ChevronLeft" size="sm" />} />
              <IconButton href={qs({ date: next })} size="sm" label="Next" icon={<AppIcon name="ChevronRight" size="sm" />} />
            </HStack>
            <Heading level={2}>{title}</Heading>
            <Button href={qs({ date: today })} variant="ghost" size="sm" label="Today" />
            <StackItem size="fill" />
            <HStack gap={3} align="center" wrap="wrap">
              <HStack gap={1}>
                {PLATFORM_ORDER.map((p) => (
                  <Link key={p} href={qs({ platform: platform === p ? null : p })} tooltip={`Only ${PLATFORMS[p].label}`} label={`Only ${PLATFORMS[p].label}`}>
                    <Card padding={1} variant={platform === p ? "blue" : "transparent"}>
                      <PlatformIcon platform={p} size={24} />
                    </Card>
                  </Link>
                ))}
              </HStack>
              <LinkTabs
                value={view}
                tabs={[
                  { value: "month", label: "Month", href: qs({ view: "month" }) },
                  { value: "week", label: "Week", href: qs({ view: "week" }) },
                ]}
              />
            </HStack>
          </HStack>
        </Section>
        <CalendarGrid days={days} items={items} canCreate={canCreate} tall={view === "week"} />
      </Card>
    </VStack>
  );
}
