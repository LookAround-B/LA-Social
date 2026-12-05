import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Code } from "@astryxdesign/core/Code";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { notFound } from "next/navigation";
import { AppIcon } from "@/components/app-icon";
import { db } from "@/lib/db";
import { requestNow } from "@/lib/request-time";
import { can, getAppContext } from "@/lib/access";
import { editorBrands, postEditorInclude, toEditorPost } from "@/lib/editor-data";
import { blobEnabled } from "@/lib/media";
import { PLATFORMS } from "@/lib/platforms";
import { VARIANT_STATUS, postDisplayStatus } from "@/lib/status";
import { fmtDateTime, timeAgo, tzLabel } from "@/lib/time";
import { BrandDot, Initials, PageHeader, PlatformIcon, Pill, StatusPill } from "@/components/ui";
import { PostEditor } from "@/components/editor/post-editor";
import { ActionButton } from "@/components/action-button";
import { ReviewPanel } from "@/components/post/review-panel";
import { cancelVariant, deletePost, duplicatePost, retryVariant, unschedulePost } from "@/actions/posts";

export const metadata = { title: "Post" };

const LOCK_MS = 5 * 60_000;

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getAppContext();
  const post = await db.post.findUnique({
    where: { id },
    include: {
      ...postEditorInclude,
      createdBy: true,
      approvals: { include: { reviewer: true, requestedBy: true }, orderBy: { createdAt: "desc" } },
    },
  });
  const access = post ? ctx.brands.find((b) => b.id === post.brandId) : null;
  if (!post || !access) notFound();

  const logs = await db.publishLog.findMany({ where: { variantId: { in: post.variants.map((v) => v.id) } }, orderBy: { startedAt: "desc" }, take: 30 });
  const canEdit = can(access.role, "post.edit");
  const canApprove = can(access.role, "post.approve");
  const now = requestNow();
  const locked = post.variants.some((v) => ["QUEUED", "PUBLISHING", "SUBMITTED"].includes(v.status) || (v.status === "SCHEDULED" && v.publishAt && v.publishAt.getTime() - now < LOCK_MS));
  const finished = post.status === "COMPLETED" && !post.variants.some((v) => v.status === "FAILED");
  const readOnlyReason = !canEdit
    ? "You have view-only access to this brand."
    : locked
      ? "Publishing now or due within 5 minutes — editing is locked to avoid racing the publisher."
      : finished
        ? "This post has finished publishing. Duplicate it to reuse the content."
        : undefined;

  const brands = canEdit ? await editorBrands(ctx, post.brandId) : [];
  const editorBrand = brands[0] ?? {
    id: post.brand.id,
    name: post.brand.name,
    color: post.brand.color,
    timezone: post.brand.timezone,
    tzLabel: tzLabel(post.brand.timezone),
    approvalRequired: post.brand.approvalRequired,
    guidelines: post.brand.guidelines,
    defaultHashtags: [],
    accounts: post.variants.map((v) => ({ id: v.account.id, platform: v.account.platform, displayName: v.account.displayName, handle: v.account.handle, status: v.account.status, isSimulated: v.account.isSimulated })),
    campaigns: [],
  };
  // Accounts that were disconnected after this post was made still need to render.
  for (const v of post.variants) {
    if (!editorBrand.accounts.some((a) => a.id === v.accountId)) {
      editorBrand.accounts.push({ id: v.account.id, platform: v.account.platform, displayName: v.account.displayName, handle: v.account.handle, status: v.account.status, isSimulated: v.account.isSimulated });
    }
  }

  const display = postDisplayStatus(post, post.variants);
  const pending = post.approvals.find((a) => a.decision === "PENDING");
  const lastRejection = post.status === "REJECTED" ? post.approvals.find((a) => a.decision === "REJECTED" && a.reviewerId) : null;
  const tz = post.brand.timezone;
  const scheduledVariants = post.variants.filter((v) => v.status !== "DRAFT");
  const deletable = canEdit && !post.variants.some((v) => ["PUBLISHED", "QUEUED", "PUBLISHING", "SUBMITTED"].includes(v.status));

  return (
    <VStack gap={6}>
      <VStack gap={2}>
        <HStack>
          <Button href="/posts" variant="ghost" size="sm" label="Posts" icon={<AppIcon name="ArrowLeft" />} />
        </HStack>
        <PageHeader
          title={post.title}
          subtitle={
            <HStack as="span" gap={2} align="center" wrap="wrap">
              <StatusPill status={display} />
              <HStack as="span" gap={1.5} align="center">
                <BrandDot color={post.brand.color} /> {post.brand.name}
              </HStack>
              <Text>·</Text>
              <Text>by {post.createdBy.name}</Text>
              {post.scheduledAt && (
                <>
                  <Text>·</Text>
                  <Text>
                    {fmtDateTime(post.scheduledAt, tz)} {tzLabel(tz)}
                  </Text>
                </>
              )}
            </HStack>
          }
          actions={
            canEdit && (
              <>
                {["SCHEDULED", "APPROVED"].includes(post.status) && !locked && (
                  <ActionButton action={unschedulePost.bind(null, post.id)} confirm="Move this post back to drafts? Nothing will publish." label="Unschedule" icon={<AppIcon name="CalendarX2" size="sm" />} />
                )}
                <ActionButton action={duplicatePost.bind(null, post.id)} then="result" label="Duplicate" icon={<AppIcon name="Copy" size="sm" />} />
                {deletable && (
                  <ActionButton action={deletePost.bind(null, post.id)} confirm="Delete this post? This can't be undone." then="/posts" variant="destructive" label="Delete" icon={<AppIcon name="Trash2" size="sm" />} />
                )}
              </>
            )
          }
        />
      </VStack>

      {lastRejection && (
        <Banner
          status="error"
          title={`${lastRejection.reviewer?.name} asked for changes`}
          description={
            <>
              {lastRejection.comment} Edit and submit again when it&apos;s ready.
            </>
          }
        />
      )}

      {post.status === "READY_FOR_REVIEW" && (
        <Card variant="yellow">
          <HStack gap={4} justify="between" align="start" wrap="wrap">
            <VStack gap={1}>
              <Heading level={2}>Waiting for review</Heading>
              <Text type="supporting">
                Submitted by {pending?.requestedBy.name ?? post.createdBy.name} {pending ? timeAgo(pending.createdAt) : ""}. {post.brand.name} needs approval before anything is scheduled.
              </Text>
            </VStack>
            {canApprove && <ReviewPanel postId={post.id} selfApprovalBlocked={post.createdById === ctx.user.id && !post.brand.allowSelfApproval && !ctx.user.isSuperAdmin} />}
          </HStack>
        </Card>
      )}

      {scheduledVariants.length > 0 && (
        <Card padding={0}>
          <HStack justify="between" align="center" wrap="wrap" gap={2} padding={4}>
            <Heading level={2}>Publishing</Heading>
            <Text type="supporting">Each platform publishes and fails independently</Text>
          </HStack>
          <List hasDividers>
            {post.variants.map((v) => {
              const s = VARIANT_STATUS[v.status];
              const vLogs = logs.filter((l) => l.variantId === v.id);
              return (
                <ListItem
                  key={v.id}
                  align="start"
                  startContent={<PlatformIcon platform={v.account.platform} size={30} />}
                  label={
                    <HStack gap={2} align="center" wrap="wrap">
                      <Text weight="semibold">{v.account.displayName}</Text>
                      <StatusPill status={s} />
                      {v.account.isSimulated && <Pill tone="slate">Sandbox</Pill>}
                    </HStack>
                  }
                  description={
                    <VStack gap={2}>
                      <Text type="supporting">
                        {v.status === "PUBLISHED"
                          ? `Published ${fmtDateTime(v.publishedAt, tz)}${v.account.isSimulated ? " · simulated, nothing posted publicly" : ""}`
                          : v.status === "AWAITING_RETRY"
                            ? `Attempt ${v.attempts} failed · next try ${v.nextAttemptAt ? timeAgo(v.nextAttemptAt) : "soon"}`
                            : v.publishAt
                              ? `${["DRAFT", "CANCELLED"].includes(v.status) ? "Planned for" : "Due"} ${fmtDateTime(v.publishAt, tz)}`
                              : "No time set"}
                        {v.attempts > 0 && v.status !== "AWAITING_RETRY" ? ` · ${v.attempts} attempt${v.attempts === 1 ? "" : "s"}` : ""}
                      </Text>
                      {v.status === "PUBLISHED" && vLogs[0]?.outcome === "published" && vLogs[0].message && <Banner status="warning" title={vLogs[0].message} />}
                      {v.lastError && v.status !== "PUBLISHED" && <Banner status="error" title={errorClassLabel(v.lastErrorClass)} description={v.lastError} />}
                      {vLogs.length > 0 && (
                        <Collapsible defaultIsOpen={false} chevronPosition="start" trigger={<Text type="supporting" weight="semibold">Publish log ({vLogs.length})</Text>}>
                          <VStack gap={1}>
                            {vLogs.map((l) => (
                              <Code key={l.id}>
                                {fmtDateTime(l.startedAt, tz)} · attempt {l.attempt} · {l.outcome}
                                {l.errorClass ? ` · ${l.errorClass}` : ""}
                                {l.message ? ` — ${l.message}` : ""}
                              </Code>
                            ))}
                          </VStack>
                        </Collapsible>
                      )}
                    </VStack>
                  }
                  endContent={
                    <HStack gap={2} wrap="wrap">
                      {v.permalink && (
                        <Button href={v.permalink} target="_blank" rel="noreferrer" size="sm" label={`View on ${PLATFORMS[v.account.platform].label}`} icon={<AppIcon name="ExternalLink" size="xsm" />} />
                      )}
                      {canEdit && ["FAILED", "PAUSED"].includes(v.status) && (
                        <ActionButton
                          action={retryVariant.bind(null, v.id)}
                          variant="primary"
                          size="sm"
                          label="Retry now"
                          icon={<AppIcon name="RotateCw" size="xsm" />}
                          disabled={v.account.status !== "CONNECTED"}
                          title={v.account.status !== "CONNECTED" ? "Reconnect the account first" : undefined}
                        />
                      )}
                      {canEdit && ["SCHEDULED", "PAUSED", "AWAITING_RETRY", "FAILED"].includes(v.status) && !locked && (
                        <ActionButton
                          action={cancelVariant.bind(null, v.id)}
                          confirm={`Stop this from publishing to ${PLATFORMS[v.account.platform].label}?`}
                          variant="ghost"
                          size="sm"
                          label="Cancel"
                          icon={<AppIcon name="XCircle" size="xsm" />}
                        />
                      )}
                    </HStack>
                  }
                />
              );
            })}
          </List>
        </Card>
      )}

      <PostEditor
        key={`${post.id}-${post.version}`}
        brands={[editorBrand]}
        initial={toEditorPost(post)}
        blob={blobEnabled()}
        readOnly={!!readOnlyReason}
        readOnlyReason={readOnlyReason}
        nowIso={new Date().toISOString()}
      />

      {post.approvals.length > 0 && (
        <Card>
          <VStack gap={3}>
            <Heading level={2}>Review history</Heading>
            <List edge="flush">
              {post.approvals.map((a) => (
                <ListItem
                  key={a.id}
                  align="start"
                  startContent={<Initials name={(a.reviewer ?? a.requestedBy).name} size={32} />}
                  label={
                    <Text>
                      <Text weight="semibold">{a.decision === "PENDING" ? a.requestedBy.name : (a.reviewer?.name ?? "System")}</Text>{" "}
                      <Text color="secondary">{a.decision === "PENDING" ? "submitted for review" : a.decision === "APPROVED" ? "approved" : a.reviewer ? "requested changes" : "superseded"}</Text>{" "}
                      <Text type="supporting">· {timeAgo(a.decidedAt ?? a.createdAt)}</Text>
                    </Text>
                  }
                  description={a.comment && a.reviewer ? <Text color="secondary">&ldquo;{a.comment}&rdquo;</Text> : undefined}
                />
              ))}
            </List>
          </VStack>
        </Card>
      )}
    </VStack>
  );
}

function errorClassLabel(c: string | null) {
  switch (c) {
    case "TRANSIENT":
      return "Temporary problem";
    case "RATE_LIMITED":
      return "Rate limited";
    case "AUTH":
      return "Account access";
    case "VALIDATION":
      return "Rejected by platform";
    case "LATE":
      return "Missed its slot";
    default:
      return "Error";
  }
}
