import { AppIcon } from "@/components/app-icon";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { db } from "@/lib/db";
import { requestNow } from "@/lib/request-time";
import { getAppContext } from "@/lib/access";
import { PLATFORMS, PLATFORM_ORDER } from "@/lib/platforms";
import { Notice, PageHeader, PlatformIcon } from "@/components/ui";

export const metadata = { title: "Analytics" };

// Analytics is Phase 4 in the PRD: it needs the platforms' insights APIs,
// which need the same app approvals as publishing. Until then this page shows
// only what we know ourselves, and never shows a missing metric as zero (ANA-07).
export default async function AnalyticsPage() {
  const ctx = await getAppContext();
  const monthAgo = new Date(requestNow() - 30 * 86_400_000);
  const rows = await Promise.all(
    PLATFORM_ORDER.map(async (p) => {
      const where = { post: { brandId: { in: ctx.scopeIds } }, account: { platform: p } };
      const [published, failed] = await Promise.all([
        db.platformVariant.count({ where: { ...where, status: "PUBLISHED", publishedAt: { gte: monthAgo } } }),
        db.platformVariant.count({ where: { ...where, status: "FAILED", updatedAt: { gte: monthAgo } } }),
      ]);
      return { p, published, failed };
    }),
  );

  return (
    <VStack gap={6}>
      <PageHeader title="Analytics" subtitle="Cross-platform performance — arriving in Phase 4." />
      <Notice title="Reach, views and engagement need platform API access">
        These come from each platform&apos;s insights API (Instagram Graph, Pages, LinkedIn Community Management, YouTube Analytics), which unlock with the same app approvals as publishing. Until then, here&apos;s what we track ourselves.
      </Notice>
      <Grid columns={{ minWidth: 240, max: 4 }} gap={4}>
        {rows.map(({ p, published, failed }) => (
          <Card key={p}>
            <VStack gap={3}>
              <HStack gap={2} align="center">
                <PlatformIcon platform={p} size={28} />
                <Text weight="semibold">{PLATFORMS[p].label}</Text>
              </HStack>
              <VStack gap={0}>
                <Text type="display-3" weight="bold">
                  {published}
                </Text>
                <Text type="supporting">posts published · 30 days</Text>
              </VStack>
              <Divider />
              <MetadataList label={{ position: "top" }} columns={2}>
                <MetadataListItem label="Publish failures">{failed}</MetadataListItem>
                <MetadataListItem label="Reach">Not available yet</MetadataListItem>
              </MetadataList>
            </VStack>
          </Card>
        ))}
      </Grid>
      <Card>
        <HStack gap={4} align="center">
          <Text color="accent">
            <AppIcon name="BarChart3" size="lg" />
          </Text>
          <Text color="secondary">
            Planned: follower growth, views, reach, impressions, engagement rate (with the formula shown), per-post trends, brand-vs-brand and campaign comparisons, and PDF/Excel export.
          </Text>
        </HStack>
      </Card>
    </VStack>
  );
}
