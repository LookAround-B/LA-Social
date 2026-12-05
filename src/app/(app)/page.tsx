import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { AppIcon } from "@/components/app-icon";
import { db } from "@/lib/db";
import { can, getAppContext, idsWith } from "@/lib/access";
import { AUDIT_LABELS } from "@/lib/audit";
import { PLATFORMS } from "@/lib/platforms";
import { VARIANT_STATUS, postDisplayStatus } from "@/lib/status";
import { DEFAULT_TZ, fmtDateTime, timeAgo } from "@/lib/time";
import { BrandDot, EmptyState, Initials, PageHeader, PlatformIcon, Stat, StatusPill } from "@/components/ui";
import { PostThumb } from "@/components/post-thumb";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const ctx = await getAppContext();
  const scope = { brandId: { in: ctx.scopeIds } };
  const now = new Date();
  const monthAgo = new Date(now.getTime() - 30 * 86_400_000);
  const weekAhead = new Date(now.getTime() + 7 * 86_400_000);
  const approverIds = idsWith(ctx, "post.approve");

  const [accounts, scheduled, drafts, published30, failed, reconnect, awaiting, upcoming, activity] = await Promise.all([
    db.socialAccount.count({ where: { ...scope, status: { not: "DISCONNECTED" } } }),
    db.post.count({ where: { ...scope, status: "SCHEDULED" } }),
    db.post.count({ where: { ...scope, status: { in: ["DRAFT", "REJECTED"] } } }),
    db.platformVariant.count({ where: { status: "PUBLISHED", publishedAt: { gte: monthAgo }, post: scope } }),
    db.platformVariant.findMany({
      where: { status: { in: ["FAILED", "PAUSED"] }, post: scope },
      include: { account: true, post: { include: { brand: true } } },
      orderBy: { updatedAt: "desc" },
      take: 6,
    }),
    db.socialAccount.findMany({ where: { ...scope, status: "NEEDS_RECONNECTION" }, include: { brand: true } }),
    approverIds.length
      ? db.post.findMany({ where: { brandId: { in: approverIds }, status: "READY_FOR_REVIEW" }, include: { brand: true, createdBy: true }, orderBy: { updatedAt: "asc" }, take: 5 })
      : Promise.resolve([]),
    db.post.findMany({
      where: { ...scope, status: { in: ["SCHEDULED", "APPROVED", "READY_FOR_REVIEW"] }, variants: { some: { publishAt: { gte: now, lte: weekAhead } } } },
      include: { brand: true, variants: { include: { account: true } }, media: { include: { asset: true }, orderBy: { position: "asc" }, take: 1 } },
      orderBy: { scheduledAt: "asc" },
      take: 8,
    }),
    db.auditEvent.findMany({
      where: { brandId: { in: ctx.scopeIds }, action: { notIn: ["auth.sign_in", "auth.sign_out", "auth.sign_in_failed"] } },
      include: { actor: true },
      orderBy: { at: "desc" },
      take: 8,
    }),
  ]);

  const attentionCount = failed.length + reconnect.length + awaiting.length;
  const first = ctx.user.name.split(" ")[0];
  const tz = ctx.brand?.timezone ?? DEFAULT_TZ;
  const brandNames = Object.fromEntries(ctx.brands.map((b) => [b.id, b]));

  if (ctx.brands.length === 0) {
    return (
      <Card>
        <EmptyState icon={<AppIcon name="Share2" size="lg" />} title="You don't have access to any brand yet" body="Ask a Super Admin or brand Admin to add you to a brand. Once they do, everything will show up here." />
      </Card>
    );
  }

  return (
    <VStack gap={6}>
      <PageHeader
        title={`Hello, ${first}`}
        subtitle={
          <>
            Here&apos;s what&apos;s happening across{" "}
            <Text color="accent" weight="semibold">
              {ctx.brand ? ctx.brand.name : "all your brands"}
            </Text>
            .
          </>
        }
        actions={<Button href="/calendar" label="Open calendar" icon={<AppIcon name="CalendarClock" size="sm" />} />}
      />

      <Grid columns={{ minWidth: 240, max: 4 }} gap={4}>
        <Stat label="Scheduled posts" value={scheduled} note="waiting for their slot" icon={<AppIcon name="Send" size="md" />} />
        <Stat label="Published · 30 days" value={published30} note="across all platforms" icon={<AppIcon name="CheckCircle2" size="md" />} />
        <Stat label="Drafts" value={drafts} note="including returned posts" icon={<AppIcon name="FilePen" size="md" />} />
        <Stat label="Connected accounts" value={accounts} note={reconnect.length ? `${reconnect.length} need reconnecting` : "all healthy"} icon={<AppIcon name="Share2" size="md" />} />
      </Grid>

      <Grid columns={{ minWidth: 420, max: 2 }} gap={4}>
        <Card>
          <VStack gap={4}>
            <HStack gap={2} align="center">
              <Heading level={2}>Needs attention</Heading>
              {attentionCount > 0 && <Badge variant="error" label={attentionCount} />}
            </HStack>
            {attentionCount === 0 ? (
              <Banner status="success" title="Nothing failed, nothing waiting on you. Good place to be." />
            ) : (
              <List hasDividers edge="flush">
                {reconnect.map((a) => (
                  <ListItem
                    key={a.id}
                    href="/accounts"
                    align="start"
                    startContent={<AppIcon name="PlugZap" size="md" color="error" />}
                    label={`${PLATFORMS[a.platform].label} · ${a.displayName} needs reconnecting`}
                    description={`${a.brand.name} — scheduled posts for this account are paused.`}
                    endContent={<AppIcon name="ArrowRight" size="sm" />}
                  />
                ))}
                {failed.map((v) => (
                  <ListItem
                    key={v.id}
                    href={`/posts/${v.postId}`}
                    align="start"
                    startContent={v.status === "FAILED" ? <AppIcon name="XCircle" size="md" color="error" /> : <AppIcon name="AlertTriangle" size="md" color="warning" />}
                    label={
                      <HStack gap={2} align="center" wrap="wrap">
                        <Text weight="semibold" maxLines={1}>
                          {v.post.title}
                        </Text>
                        <StatusPill status={VARIANT_STATUS[v.status]} />
                      </HStack>
                    }
                    description={
                      <VStack gap={1}>
                        <HStack gap={1.5} align="center">
                          <PlatformIcon platform={v.account.platform} size={15} />
                          <Text type="supporting">
                            {v.account.displayName} · {v.post.brand.name}
                          </Text>
                        </HStack>
                        {v.lastError && (
                          <Text type="supporting" maxLines={2}>
                            {v.lastError}
                          </Text>
                        )}
                      </VStack>
                    }
                    endContent={<AppIcon name="ArrowRight" size="sm" />}
                  />
                ))}
                {awaiting.map((p) => (
                  <ListItem
                    key={p.id}
                    href={`/posts/${p.id}`}
                    align="start"
                    startContent={<AppIcon name="FilePen" size="md" color="warning" />}
                    label={`Review "${p.title}"`}
                    description={`${p.createdBy.name} · ${p.brand.name} · waiting ${timeAgo(p.updatedAt).replace(" ago", "")}`}
                    endContent={<AppIcon name="ArrowRight" size="sm" />}
                  />
                ))}
              </List>
            )}
          </VStack>
        </Card>

        <Card>
          <VStack gap={4}>
            <HStack justify="between" align="center">
              <Heading level={2}>Recent activity</Heading>
              {can(ctx.topRole, "audit.view") && <Link href="/settings/audit">Audit log</Link>}
            </HStack>
            {activity.length === 0 ? (
              <Text color="secondary">Nothing has happened here yet.</Text>
            ) : (
              <List edge="flush">
                {activity.map((a) => (
                  <ListItem
                    key={a.id}
                    align="start"
                    startContent={a.actor ? <Initials name={a.actor.name} size={32} /> : <AppIcon name="Send" size="sm" color="accent" />}
                    label={
                      <Text>
                        <Text weight="semibold">{a.actor?.name ?? "Publisher"}</Text>{" "}
                        <Text color="secondary">{(AUDIT_LABELS[a.action] ?? a.action).toLowerCase()}</Text>{" "}
                        {typeof a.metadata === "object" && a.metadata && "title" in a.metadata ? <Text weight="medium">&quot;{String(a.metadata.title)}&quot;</Text> : null}
                        {typeof a.metadata === "object" && a.metadata && "platform" in a.metadata ? (
                          <Text color="secondary"> on {PLATFORMS[a.metadata.platform as keyof typeof PLATFORMS]?.label}</Text>
                        ) : null}
                      </Text>
                    }
                    description={
                      <HStack gap={1.5} align="center">
                        {a.brandId && brandNames[a.brandId] && (
                          <>
                            <BrandDot color={brandNames[a.brandId].color} size={7} />
                            <Text type="supporting">{brandNames[a.brandId].name} ·</Text>
                          </>
                        )}
                        <Text type="supporting">{timeAgo(a.at)}</Text>
                      </HStack>
                    }
                  />
                ))}
              </List>
            )}
          </VStack>
        </Card>
      </Grid>

      <Card padding={0}>
        <HStack justify="between" align="center" padding={4}>
          <VStack gap={0}>
            <Heading level={2}>Coming up this week</Heading>
            <Text type="supporting">Times shown in {tz === "Asia/Kolkata" ? "IST" : tz}</Text>
          </VStack>
          <Link href="/posts">All posts</Link>
        </HStack>
        {upcoming.length === 0 ? (
          <EmptyState
            icon={<AppIcon name="CalendarClock" size="lg" />}
            title="Nothing scheduled for the next 7 days"
            body="Gaps hurt reach. Plan something from the calendar."
            action={<Button href="/posts/new" variant="primary" label="Create a post" />}
          />
        ) : (
          <List hasDividers>
            {upcoming.map((p) => (
              <ListItem
                key={p.id}
                href={`/posts/${p.id}`}
                startContent={<PostThumb asset={p.media[0]?.asset} contentType={p.contentType} color={p.brand.color} size={44} />}
                label={p.title}
                description={
                  <HStack gap={1.5} align="center">
                    <BrandDot color={p.brand.color} size={7} />
                    <Text type="supporting">{p.brand.name}</Text>
                  </HStack>
                }
                endContent={
                  <HStack gap={4} align="center">
                    <HStack gap={1}>
                      {p.variants.map((v) => (
                        <PlatformIcon key={v.id} platform={v.account.platform} size={20} />
                      ))}
                    </HStack>
                    <Text type="supporting" weight="medium">
                      {fmtDateTime(p.scheduledAt ?? p.variants[0]?.publishAt, p.brand.timezone)}
                    </Text>
                    <StatusPill status={postDisplayStatus(p, p.variants)} />
                  </HStack>
                }
              />
            ))}
          </List>
        )}
      </Card>
    </VStack>
  );
}
