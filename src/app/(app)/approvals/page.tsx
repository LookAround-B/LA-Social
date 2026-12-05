import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { AppIcon } from "@/components/app-icon";
import { db } from "@/lib/db";
import { getAppContext, idsWith } from "@/lib/access";
import { fmtDateTime, timeAgo } from "@/lib/time";
import { BrandDot, EmptyState, PageHeader, PlatformIcon } from "@/components/ui";
import { PostThumb } from "@/components/post-thumb";
import { ReviewPanel } from "@/components/post/review-panel";
import { StackItem } from "@astryxdesign/core/Stack";

export const metadata = { title: "Approvals" };

export default async function ApprovalsPage() {
  const ctx = await getAppContext();
  const approverIds = idsWith(ctx, "post.approve");
  const [queue, mine] = await Promise.all([
    approverIds.length
      ? db.post.findMany({
          where: { brandId: { in: approverIds }, status: "READY_FOR_REVIEW" },
          include: { brand: true, createdBy: true, variants: { include: { account: true } }, media: { where: { role: "media" }, include: { asset: true }, orderBy: { position: "asc" }, take: 1 } },
          orderBy: { updatedAt: "asc" },
        })
      : Promise.resolve([]),
    db.post.findMany({
      where: { brandId: { in: ctx.scopeIds }, createdById: ctx.user.id, status: { in: ["READY_FOR_REVIEW", "REJECTED"] } },
      include: { brand: true, approvals: { where: { decision: "REJECTED", reviewerId: { not: null } }, include: { reviewer: true }, orderBy: { decidedAt: "desc" }, take: 1 } },
      orderBy: { updatedAt: "desc" },
    }),
  ]);

  return (
    <VStack gap={6}>
      <PageHeader title="Approvals" subtitle="Posts on brands that need sign-off before they can be scheduled. Oldest first." />

      {approverIds.length > 0 && (
        <VStack gap={3}>
          {queue.length === 0 ? (
            <Card>
              <EmptyState icon={<AppIcon name="CheckCheck" size="lg" />} title="Nothing waiting for review" body="When someone submits a post on a brand you approve, it shows up here and you get a notification." />
            </Card>
          ) : (
            queue.map((p) => (
              <Card key={p.id}>
                <HStack gap={4} align="start" wrap="wrap">
                  <PostThumb asset={p.media[0]?.asset} contentType={p.contentType} color={p.brand.color} size={88} />
                  <StackItem size="fill"><VStack gap={2}>
                    <Link href={`/posts/${p.id}`} color="primary" type="large" weight="bold">
                      {p.title}
                    </Link>
                    <HStack gap={2} align="center" wrap="wrap">
                      <BrandDot color={p.brand.color} />
                      <Text type="supporting">
                        {p.brand.name} · {p.createdBy.name} · submitted {timeAgo(p.updatedAt)}
                        {p.scheduledAt && <> · for {fmtDateTime(p.scheduledAt, p.brand.timezone)}</>}
                      </Text>
                    </HStack>
                    <Text maxLines={3} color={p.baseCaption ? "primary" : "secondary"}>
                      {p.baseCaption || "No caption"}
                    </Text>
                    <HStack gap={1.5} align="center">
                      {p.variants.map((v) => (
                        <PlatformIcon key={v.id} platform={v.account.platform} size={22} />
                      ))}
                      <Link href={`/posts/${p.id}`}>
                        Open full post →
                      </Link>
                    </HStack>
                  </VStack></StackItem>
                  <VStack width={320}>
                    <ReviewPanel postId={p.id} compact selfApprovalBlocked={p.createdById === ctx.user.id && !p.brand.allowSelfApproval && !ctx.user.isSuperAdmin} />
                  </VStack>
                </HStack>
              </Card>
            ))
          )}
        </VStack>
      )}

      {mine.length > 0 && (
        <VStack gap={3}>
          <Heading level={2}>Your submissions</Heading>
          <Card padding={0}>
            <List hasDividers>
              {mine.map((p) => (
                <ListItem
                  key={p.id}
                  href={`/posts/${p.id}`}
                  align="first-line"
                  startContent={<BrandDot color={p.brand.color} size={9} />}
                  label={p.title}
                  description={
                    p.status === "REJECTED" && p.approvals[0] ? (
                      <Text type="supporting">
                        {p.approvals[0].reviewer?.name}: &ldquo;{p.approvals[0].comment}&rdquo;
                      </Text>
                    ) : (
                      `Waiting for review · ${p.brand.name}`
                    )
                  }
                  endContent={p.status === "REJECTED" ? <Badge variant="red" label="Changes requested" /> : <Badge variant="orange" label="In review" />}
                />
              ))}
            </List>
          </Card>
        </VStack>
      )}

      {approverIds.length === 0 && mine.length === 0 && (
        <Card>
          <EmptyState icon={<AppIcon name="CheckCheck" size="lg" />} title="Nothing to review" body="You don't approve posts on any brand in view, and none of your posts are waiting for review." />
        </Card>
      )}
    </VStack>
  );
}
