"use client";

import { Badge } from "@astryxdesign/core/Badge";
import { Tab, TabList } from "@astryxdesign/core/TabList";

/** Tabs that navigate: each tab is a link, so the URL stays the source of truth. */
export function LinkTabs({ value, tabs }: { value: string; tabs: { value: string; label: string; href: string; count?: number; isAlert?: boolean }[] }) {
  return (
    <TabList value={value} onChange={() => {}}>
      {tabs.map((t) => (
        <Tab key={t.value} value={t.value} label={t.label} href={t.href} endContent={t.count ? <Badge variant={t.isAlert ? "error" : "neutral"} label={t.count} /> : undefined} />
      ))}
    </TabList>
  );
}
