import Link from "next/link";
import { CheckCheck } from "lucide-react";
import { db } from "@/lib/db";
import { getAppContext, idsWith } from "@/lib/access";
import { fmtDateTime, timeAgo } from "@/lib/time";
import { BrandDot, EmptyState, PageHeader, PlatformIcon } from "@/components/ui";
import { PostThumb } from "@/components/post-thumb";
import { ReviewPanel } from "@/components/post/review-panel";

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
    <>
      <PageHeader title="Approvals" subtitle="Posts on brands that need sign-off before they can be scheduled. Oldest first." />

      {approverIds.length > 0 && (
        <div className="space-y-3">
          {queue.length === 0 ? (
            <div className="card">
              <EmptyState icon={<CheckCheck size={22} />} title="Nothing waiting for review" body="When someone submits a post on a brand you approve, it shows up here and you get a notification." />
            </div>
          ) : (
            queue.map((p) => (
              <article key={p.id} className="card card-pad flex flex-col gap-4 lg:flex-row lg:items-start">
                <PostThumb asset={p.media[0]?.asset} contentType={p.contentType} color={p.brand.color} size={88} />
                <div className="min-w-0 flex-1">
                  <Link href={`/posts/${p.id}`} className="text-[15px] font-bold hover:text-primary">
                    {p.title}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-2">
                    <BrandDot color={p.brand.color} /> {p.brand.name} · {p.createdBy.name} · submitted {timeAgo(p.updatedAt)}
                    {p.scheduledAt && <> · for {fmtDateTime(p.scheduledAt, p.brand.timezone)}</>}
                  </div>
                  <p className="mt-2.5 line-clamp-3 whitespace-pre-wrap text-[13px] leading-relaxed text-ink">{p.baseCaption || <span className="text-muted">No caption</span>}</p>
                  <div className="mt-3 flex items-center gap-1.5">
                    {p.variants.map((v) => (
                      <PlatformIcon key={v.id} platform={v.account.platform} size={22} />
                    ))}
                    <Link href={`/posts/${p.id}`} className="ml-2 text-[12.5px] font-semibold text-primary">
                      Open full post →
                    </Link>
                  </div>
                </div>
                <div className="lg:w-[300px]">
                  <ReviewPanel postId={p.id} compact selfApprovalBlocked={p.createdById === ctx.user.id && !p.brand.allowSelfApproval && !ctx.user.isSuperAdmin} />
                </div>
              </article>
            ))
          )}
        </div>
      )}

      {mine.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-[16px] font-bold">Your submissions</h2>
          <div className="card overflow-hidden">
            {mine.map((p) => (
              <Link key={p.id} href={`/posts/${p.id}`} className="list-row flex items-start gap-3 px-6 py-3.5">
                <BrandDot color={p.brand.color} size={9} />
                <div className="-mt-1 min-w-0 flex-1">
                  <div className="text-[13.5px] font-semibold">{p.title}</div>
                  {p.status === "REJECTED" && p.approvals[0] ? (
                    <div className="mt-0.5 text-[12.5px] text-red-700 dark:text-red-300">
                      {p.approvals[0].reviewer?.name}: &ldquo;{p.approvals[0].comment}&rdquo;
                    </div>
                  ) : (
                    <div className="mt-0.5 text-[12.5px] text-muted">Waiting for review · {p.brand.name}</div>
                  )}
                </div>
                <span className={p.status === "REJECTED" ? "pill bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300" : "pill bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"}>
                  {p.status === "REJECTED" ? "Changes requested" : "In review"}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {approverIds.length === 0 && mine.length === 0 && (
        <div className="card">
          <EmptyState icon={<CheckCheck size={22} />} title="Nothing to review" body="You don't approve posts on any brand in view, and none of your posts are waiting for review." />
        </div>
      )}
    </>
  );
}
