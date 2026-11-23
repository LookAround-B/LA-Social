import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarX2, Copy, ExternalLink, MessageSquareWarning, RotateCw, Trash2, XCircle } from "lucide-react";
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
    <>
      <Link href="/posts" className="mb-3 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-2 hover:text-primary">
        <ArrowLeft size={14} /> Posts
      </Link>
      <PageHeader
        title={post.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <StatusPill status={display} />
            <span className="flex items-center gap-1.5">
              <BrandDot color={post.brand.color} /> {post.brand.name}
            </span>
            <span className="text-muted">·</span>
            <span>by {post.createdBy.name}</span>
            {post.scheduledAt && (
              <>
                <span className="text-muted">·</span>
                <span>{fmtDateTime(post.scheduledAt, tz)} {tzLabel(tz)}</span>
              </>
            )}
          </span>
        }
        actions={
          canEdit && (
            <>
              {["SCHEDULED", "APPROVED"].includes(post.status) && !locked && (
                <ActionButton action={unschedulePost.bind(null, post.id)} confirm="Move this post back to drafts? Nothing will publish." className="btn btn-outline">
                  <CalendarX2 size={15} /> Unschedule
                </ActionButton>
              )}
              <ActionButton action={duplicatePost.bind(null, post.id)} then="result" className="btn btn-outline">
                <Copy size={15} /> Duplicate
              </ActionButton>
              {deletable && (
                <ActionButton action={deletePost.bind(null, post.id)} confirm="Delete this post? This can't be undone." then="/posts" className="btn btn-danger">
                  <Trash2 size={15} /> Delete
                </ActionButton>
              )}
            </>
          )
        }
      />

      {lastRejection && (
        <div className="mb-4 flex items-start gap-3 rounded-[14px] border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
          <MessageSquareWarning size={17} className="mt-px shrink-0" />
          <div>
            <div className="font-semibold">{lastRejection.reviewer?.name} asked for changes</div>
            <p className="mt-0.5">{lastRejection.comment}</p>
            <p className="mt-1 text-[12px] opacity-80">Edit and submit again when it&apos;s ready.</p>
          </div>
        </div>
      )}

      {post.status === "READY_FOR_REVIEW" && (
        <section className="card card-pad mb-[18px] border-[#FCE3BF] bg-[#FFFBF5] dark:border-amber-900/50 dark:bg-amber-950/10">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-bold">Waiting for review</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-2">
                Submitted by {pending?.requestedBy.name ?? post.createdBy.name} {pending ? timeAgo(pending.createdAt) : ""}. {post.brand.name} needs approval before anything is scheduled.
              </p>
            </div>
            {canApprove && <ReviewPanel postId={post.id} selfApprovalBlocked={post.createdById === ctx.user.id && !post.brand.allowSelfApproval && !ctx.user.isSuperAdmin} />}
          </div>
        </section>
      )}

      {scheduledVariants.length > 0 && (
        <section className="card mb-[18px] overflow-hidden">
          <div className="flex items-center justify-between px-6 pb-2 pt-5">
            <h2 className="text-[16px] font-bold">Publishing</h2>
            <span className="text-[12px] text-muted">Each platform publishes and fails independently</span>
          </div>
          <div>
            {post.variants.map((v) => {
              const s = VARIANT_STATUS[v.status];
              const vLogs = logs.filter((l) => l.variantId === v.id);
              return (
                <div key={v.id} className="list-row px-6 py-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <PlatformIcon platform={v.account.platform} size={30} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-[13.5px] font-semibold">
                        {v.account.displayName}
                        <StatusPill status={s} />
                        {v.account.isSimulated && <Pill tone="slate" dot={false}>Sandbox</Pill>}
                      </div>
                      <div className="mt-0.5 text-[12px] text-muted">
                        {v.status === "PUBLISHED"
                          ? `Published ${fmtDateTime(v.publishedAt, tz)}${v.account.isSimulated ? " · simulated, nothing posted publicly" : ""}`
                          : v.status === "AWAITING_RETRY"
                            ? `Attempt ${v.attempts} failed · next try ${v.nextAttemptAt ? timeAgo(v.nextAttemptAt) : "soon"}`
                            : v.publishAt
                              ? `${["DRAFT", "CANCELLED"].includes(v.status) ? "Planned for" : "Due"} ${fmtDateTime(v.publishAt, tz)}`
                              : "No time set"}
                        {v.attempts > 0 && v.status !== "AWAITING_RETRY" ? ` · ${v.attempts} attempt${v.attempts === 1 ? "" : "s"}` : ""}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {v.permalink && (
                        <a href={v.permalink} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
                          <ExternalLink size={13} /> View on {PLATFORMS[v.account.platform].label}
                        </a>
                      )}
                      {canEdit && ["FAILED", "PAUSED"].includes(v.status) && (
                        <ActionButton action={retryVariant.bind(null, v.id)} className="btn btn-primary btn-sm" disabled={v.account.status !== "CONNECTED"} title={v.account.status !== "CONNECTED" ? "Reconnect the account first" : undefined}>
                          <RotateCw size={13} /> Retry now
                        </ActionButton>
                      )}
                      {canEdit && ["SCHEDULED", "PAUSED", "AWAITING_RETRY", "FAILED"].includes(v.status) && !locked && (
                        <ActionButton action={cancelVariant.bind(null, v.id)} confirm={`Stop this from publishing to ${PLATFORMS[v.account.platform].label}?`} className="btn btn-ghost btn-sm">
                          <XCircle size={13} /> Cancel
                        </ActionButton>
                      )}
                    </div>
                  </div>
                  {v.status === "PUBLISHED" && vLogs[0]?.outcome === "published" && vLogs[0].message && (
                    <div className="ml-[42px] mt-2.5 rounded-[10px] bg-[#FFF8EE] px-3 py-2 text-[12.5px] text-[#92400E] dark:bg-amber-950/30 dark:text-amber-200">{vLogs[0].message}</div>
                  )}
                  {v.lastError && v.status !== "PUBLISHED" && (
                    <div className="ml-[42px] mt-2.5 rounded-[10px] bg-red-50 px-3 py-2 text-[12.5px] text-red-800 dark:bg-red-950/40 dark:text-red-200">
                      <span className="font-semibold">{errorClassLabel(v.lastErrorClass)}:</span> {v.lastError}
                    </div>
                  )}
                  {vLogs.length > 0 && (
                    <details className="ml-[42px] mt-2 text-[12px]">
                      <summary className="cursor-pointer font-semibold text-ink-2">Publish log ({vLogs.length})</summary>
                      <ul className="mt-2 space-y-1 font-mono text-[11.5px] text-ink-2">
                        {vLogs.map((l) => (
                          <li key={l.id}>
                            {fmtDateTime(l.startedAt, tz)} · attempt {l.attempt} · {l.outcome}
                            {l.errorClass ? ` · ${l.errorClass}` : ""}
                            {l.message ? ` — ${l.message}` : ""}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        </section>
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
        <section className="card card-pad mt-[18px]">
          <h2 className="mb-3 text-[15px] font-bold">Review history</h2>
          <ul className="space-y-3">
            {post.approvals.map((a) => (
              <li key={a.id} className="flex gap-3 text-[13px]">
                <Initials name={(a.reviewer ?? a.requestedBy).name} size={30} />
                <div>
                  <div>
                    <span className="font-semibold">{a.decision === "PENDING" ? a.requestedBy.name : a.reviewer?.name ?? "System"}</span>{" "}
                    <span className="text-ink-2">{a.decision === "PENDING" ? "submitted for review" : a.decision === "APPROVED" ? "approved" : a.reviewer ? "requested changes" : "superseded"}</span>{" "}
                    <span className="text-[12px] text-muted">· {timeAgo(a.decidedAt ?? a.createdAt)}</span>
                  </div>
                  {a.comment && a.reviewer && <p className="mt-0.5 text-ink-2">&ldquo;{a.comment}&rdquo;</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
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
