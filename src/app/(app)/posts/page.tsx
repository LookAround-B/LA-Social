import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { Platform, Prisma } from "@prisma/client";
import { AppIcon } from "@/components/app-icon";
import { db } from "@/lib/db";
import { can, getAppContext } from "@/lib/access";
import { PLATFORMS, PLATFORM_ORDER } from "@/lib/platforms";
import { VARIANT_STATUS, postDisplayStatus } from "@/lib/status";
import { fmtDateTime, timeAgo } from "@/lib/time";
import { BrandDot, EmptyState, PageHeader, PlatformIcon, StatusPill } from "@/components/ui";
import { PostThumb } from "@/components/post-thumb";
import { LinkTabs } from "@/components/link-tabs";
import { SearchBox } from "@/components/search-box";
import { StackItem } from "@astryxdesign/core/Stack";

export const metadata = { title: "Posts" };

const TABS = [
  { id: "upcoming", label: "Upcoming" },
  { id: "review", label: "In review" },
  { id: "drafts", label: "Drafts" },
  { id: "publishing", label: "Publishing" },
  { id: "published", label: "Published" },
  { id: "failed", label: "Failed" },
  { id: "all", label: "All" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function whereFor(tab: Tab): Prisma.PostWhereInput {
  switch (tab) {
    case "upcoming":
      return { status: { in: ["SCHEDULED", "APPROVED"] }, variants: { none: { status: { in: ["FAILED", "PAUSED"] } } } };
    case "review":
      return { status: "READY_FOR_REVIEW" };
    case "drafts":
      return { status: { in: ["DRAFT", "REJECTED"] } };
    case "publishing":
      return { variants: { some: { status: { in: ["QUEUED", "PUBLISHING", "SUBMITTED", "AWAITING_RETRY"] } } } };
    case "published":
      return { status: "COMPLETED", variants: { some: { status: "PUBLISHED" } } };
    case "failed":
      return { variants: { some: { status: { in: ["FAILED", "PAUSED"] } } } };
    default:
      return {};
  }
}

export default async function PostsPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; platform?: string }> }) {
  const ctx = await getAppContext();
  const sp = await searchParams;
  const tab: Tab = (TABS.find((t) => t.id === sp.tab)?.id ?? "upcoming") as Tab;
  const q = sp.q?.trim() ?? "";
  const platform = PLATFORM_ORDER.includes(sp.platform as Platform) ? (sp.platform as Platform) : null;

  const base: Prisma.PostWhereInput = {
    brandId: { in: ctx.scopeIds },
    ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { baseCaption: { contains: q, mode: "insensitive" } }] } : {}),
    ...(platform ? { variants: { some: { account: { platform } } } } : {}),
  };
  const [posts, counts] = await Promise.all([
    db.post.findMany({
      where: { AND: [base, whereFor(tab)] },
      include: {
        brand: true,
        createdBy: true,
        variants: { include: { account: true } },
        media: { where: { role: "media" }, include: { asset: true }, orderBy: { position: "asc" }, take: 1 },
      },
      orderBy: tab === "upcoming" ? [{ scheduledAt: "asc" }] : tab === "drafts" || tab === "review" ? [{ updatedAt: "desc" }] : [{ scheduledAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
      take: 100,
    }),
    Promise.all(TABS.map((t) => db.post.count({ where: { AND: [base, whereFor(t.id)] } }))),
  ]);
  const canCreate = ctx.brands.some((b) => can(b.role, "post.edit"));
  const qs = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams({ tab, ...(q ? { q } : {}), ...(platform ? { platform } : {}) });
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    return `/posts?${p.toString()}`;
  };

  return (
    <VStack gap={6}>
      <PageHeader
        title="Posts"
        subtitle="Everything planned, in review and published — the publishing queue for your brands."
        actions={canCreate && <Button href="/posts/new" variant="primary" label="New post" icon={<AppIcon name="Plus" size="sm" />} />}
      />

      <VStack gap={3}>
        <LinkTabs value={tab} tabs={TABS.map((t, i) => ({ value: t.id, label: t.label, href: qs({ tab: t.id }), count: counts[i], isAlert: t.id === "failed" }))} />
        <HStack gap={3} align="center" wrap="wrap">
          <VStack width={320}>
          <form action="/posts">
            <input type="hidden" name="tab" value={tab} />
            {platform && <input type="hidden" name="platform" value={platform} />}
            <SearchBox name="q" defaultValue={q} label="Search posts" placeholder="Search titles and captions" />
          </form>
          </VStack>
          <StackItem size="fill" />
          <HStack gap={1}>
            {PLATFORM_ORDER.map((p) => (
              <Link key={p} href={qs({ platform: platform === p ? null : p })} tooltip={`Only ${PLATFORMS[p].label}`} label={`Only ${PLATFORMS[p].label}`}>
                <Card padding={1} variant={platform === p ? "blue" : "transparent"}>
                  <PlatformIcon platform={p} size={28} />
                </Card>
              </Link>
            ))}
          </HStack>
        </HStack>
      </VStack>

      <Card padding={0}>
        {posts.length === 0 ? (
          <EmptyState
            icon={<AppIcon name="FileText" size="lg" />}
            title={q || platform ? "Nothing matches those filters" : tab === "failed" ? "No failures" : "Nothing here yet"}
            body={tab === "failed" ? "Every publish went through." : undefined}
            action={canCreate && tab !== "failed" ? <Button href="/posts/new" variant="primary" label="Create a post" /> : undefined}
          />
        ) : (
          <Table hasHover>
            <TableHeader>
              <TableRow>
                <TableHeaderCell>Post</TableHeaderCell>
                <TableHeaderCell>Platforms</TableHeaderCell>
                <TableHeaderCell>When</TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {posts.map((p) => {
                const when = p.status === "COMPLETED" ? (p.variants.find((v) => v.publishedAt)?.publishedAt ?? p.scheduledAt) : (p.scheduledAt ?? p.variants.find((v) => v.publishAt)?.publishAt);
                return (
                  <TableRow key={p.id}>
                    <TableCell>
                      <HStack gap={3} align="center">
                        <PostThumb asset={p.media[0]?.asset} contentType={p.contentType} color={p.brand.color} size={46} />
                        <StackItem size="fill"><VStack gap={0}>
                          <Link href={`/posts/${p.id}`} color="primary" weight="semibold" maxLines={1}>
                            {p.title}
                          </Link>
                          <HStack gap={1.5} align="center">
                            <BrandDot color={p.brand.color} size={7} />
                            <Text type="supporting" maxLines={1}>
                              {p.brand.name} · {p.createdBy.name} · edited {timeAgo(p.updatedAt)}
                            </Text>
                          </HStack>
                        </VStack></StackItem>
                      </HStack>
                    </TableCell>
                    <TableCell>
                      <HStack gap={1} wrap="wrap">
                        {p.variants.map((v) => (
                          <HStack key={v.id} gap={0.5} align="center">
                            <PlatformIcon platform={v.account.platform} size={24} />
                            {["FAILED", "PAUSED", "PUBLISHED", "AWAITING_RETRY"].includes(v.status) && (
                              <StatusDot
                                variant={v.status === "PUBLISHED" ? "success" : v.status === "FAILED" ? "error" : "warning"}
                                label={`${PLATFORMS[v.account.platform].label}: ${VARIANT_STATUS[v.status].label}`}
                                tooltip={`${PLATFORMS[v.account.platform].label}: ${VARIANT_STATUS[v.status].label}`}
                              />
                            )}
                          </HStack>
                        ))}
                      </HStack>
                    </TableCell>
                    <TableCell>
                      <Text type="supporting">{when ? fmtDateTime(when, p.brand.timezone) : "Not set"}</Text>
                    </TableCell>
                    <TableCell>
                      <StatusPill status={postDisplayStatus(p, p.variants)} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
    </VStack>
  );
}
