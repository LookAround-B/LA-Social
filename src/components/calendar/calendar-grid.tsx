"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Link } from "@astryxdesign/core/Link";
import { StackItem } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { Platform } from "@prisma/client";
import { reschedulePost } from "@/actions/posts";
import { toast } from "@/lib/toast";
import type { Tone } from "@/lib/status";
import { BrandDot, PlatformIcon, Pill } from "@/components/ui";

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
    <VStack gap={2} padding={2} aria-busy={pending}>
      <Grid columns={7} gap={1}>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <Text key={d} type="supporting" weight="semibold" justify="center" display="block">
            {d.toUpperCase()}
          </Text>
        ))}
      </Grid>
      <Grid columns={7} gap={1}>
        {days.map((d) => {
          const list = (byDay.get(d.key) ?? []).sort((a, b) => a.sortKey - b.sortKey);
          const droppable = !!dragging && !d.isPast;
          return (
            <VStack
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
            >
              <Card padding={1.5} minHeight={tall ? 420 : 124} variant={over === d.key ? "blue" : d.inMonth ? "default" : "muted"}>
                <VStack gap={1}>
                  <HStack justify="between" align="center" paddingInline={1}>
                    <Text type="supporting" weight={d.isToday ? "bold" : "semibold"} color={d.isToday ? "accent" : d.inMonth ? "primary" : "secondary"}>
                      {d.label}
                    </Text>
                    {canCreate && !d.isPast && <IconButton href={`/posts/new?date=${d.key}`} variant="ghost" size="sm" label={`New post on ${d.key}`} icon={<Icon icon={Plus} size="sm" />} />}
                  </HStack>
                  {list.map((i) => (
                    <Link
                      key={i.id}
                      href={`/posts/${i.id}`}
                      color="primary"
                      display="block"
                      draggable={i.draggable}
                      onDragStart={(e: React.DragEvent) => {
                        e.dataTransfer.effectAllowed = "move";
                        setDragging(i.id);
                      }}
                      onDragEnd={() => {
                        setDragging(null);
                        setOver(null);
                      }}
                      tooltip={`${i.title} · ${i.brandName} · ${i.statusLabel}${i.draggable ? " · drag to move" : ""}`}
                    >
                      <Card padding={1.5} variant={i.attention ? "red" : "default"} elevation={dragging === i.id ? "med" : "none"}>
                        <VStack gap={0.5}>
                          <HStack gap={1} align="center">
                            <BrandDot color={i.brandColor} size={6} />
                            <Text type="supporting" weight="semibold">
                              {i.time}
                            </Text>
                            <StackItem size="fill" />
                            {i.platforms.map((p, n) => (
                              <PlatformIcon key={n} platform={p} size={13} />
                            ))}
                          </HStack>
                          <Text display="block" type="supporting" weight="semibold" color="primary" maxLines={1} hasTruncateTooltip={false}>
                            {i.title}
                          </Text>
                          {(i.attention || tall) && (
                            <HStack>
                              <Pill tone={i.attention ? "red" : i.tone}>{i.statusLabel}</Pill>
                            </HStack>
                          )}
                        </VStack>
                      </Card>
                    </Link>
                  ))}
                </VStack>
              </Card>
            </VStack>
          );
        })}
      </Grid>
    </VStack>
  );
}
