import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, FilePen, PlugZap, Send, Share2, XCircle } from "lucide-react";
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
      <div className="card">
        <EmptyState icon={<Share2 size={22} />} title="You don't have access to any brand yet" body="Ask a Super Admin or brand Admin to add you to a brand. Once they do, everything will show up here." />
      </div>
    );
  }

  return (
    <div className="space-y-[22px]">
      <PageHeader
        title={`Hello, ${first}`}
        subtitle={<>Here&apos;s what&apos;s happening across {ctx.brand ? <strong className="font-semibold text-primary">{ctx.brand.name}</strong> : <strong className="font-semibold text-primary">all your brands</strong>}.</>}
        actions={
          <Link href="/calendar" className="btn btn-outline">
            <CalendarClock size={16} /> Open calendar
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-[18px] sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Scheduled posts" value={scheduled} note="waiting for their slot" icon={<Send size={19} />} tint="rgba(124,58,237,.1)" ink="#7C3AED" />
        <Stat label="Published · 30 days" value={published30} note="across all platforms" icon={<CheckCircle2 size={19} />} tint="rgba(22,163,74,.1)" ink="#16A34A" />
        <Stat label="Drafts" value={drafts} note="including returned posts" icon={<FilePen size={19} />} tint="rgba(37,99,235,.1)" ink="#2563EB" />
        <Stat label="Connected accounts" value={accounts} note={reconnect.length ? `${reconnect.length} need reconnecting` : "all healthy"} icon={<Share2 size={19} />} tint="rgba(14,116,144,.1)" ink="#0E7490" />
      </div>

      <div className="grid grid-cols-1 gap-[18px] xl:grid-cols-[1.25fr_1fr]">
        <section className="card card-pad">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h2 className="text-[16px] font-bold">Needs attention</h2>
              {attentionCount > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-600 dark:bg-red-950/50">{attentionCount}</span>}
            </div>
          </div>
          {attentionCount === 0 ? (
            <div className="flex items-center gap-3 rounded-[14px] border border-[#D9F2E3] bg-[#F0FBF4] px-4 py-3.5 text-[13px] text-[#15803D] dark:border-green-900/50 dark:bg-green-950/30 dark:text-green-300">
              <CheckCircle2 size={18} /> Nothing failed, nothing waiting on you. Good place to be.
            </div>
          ) : (
            <div className="space-y-2">
              {reconnect.map((a) => (
                <Link key={a.id} href="/accounts" className="flex items-start gap-3 rounded-[12px] border border-red-100 bg-red-50/60 p-3 hover:border-red-200 dark:border-red-900/40 dark:bg-red-950/20">
                  <PlugZap size={18} className="mt-0.5 shrink-0 text-red-600" />
                  <div className="min-w-0 flex-1 text-[13px]">
                    <div className="font-semibold">{PLATFORMS[a.platform].label} · {a.displayName} needs reconnecting</div>
                    <div className="text-ink-2">{a.brand.name} — scheduled posts for this account are paused.</div>
                  </div>
                  <ArrowRight size={15} className="mt-1 text-muted" />
                </Link>
              ))}
              {failed.map((v) => (
                <Link key={v.id} href={`/posts/${v.postId}`} className="flex items-start gap-3 rounded-[12px] border border-line p-3 hover:border-primary-line">
                  {v.status === "FAILED" ? <XCircle size={18} className="mt-0.5 shrink-0 text-red-600" /> : <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" />}
                  <div className="min-w-0 flex-1 text-[13px]">
                    <div className="flex flex-wrap items-center gap-2 font-semibold">
                      <span className="truncate">{v.post.title}</span>
                      <StatusPill status={VARIANT_STATUS[v.status]} />
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-ink-2">
                      <PlatformIcon platform={v.account.platform} size={15} /> {v.account.displayName} · {v.post.brand.name}
                    </div>
                    {v.lastError && <div className="mt-1 line-clamp-2 text-[12px] text-muted">{v.lastError}</div>}
                  </div>
                  <ArrowRight size={15} className="mt-1 text-muted" />
                </Link>
              ))}
              {awaiting.map((p) => (
                <Link key={p.id} href={`/posts/${p.id}`} className="flex items-start gap-3 rounded-[12px] border border-[#FCE3BF] bg-[#FFF8EE] p-3 hover:border-amber-300 dark:border-amber-900/40 dark:bg-amber-950/20">
                  <FilePen size={18} className="mt-0.5 shrink-0 text-amber-600" />
                  <div className="min-w-0 flex-1 text-[13px]">
                    <div className="font-semibold">Review &quot;{p.title}&quot;</div>
                    <div className="text-ink-2">{p.createdBy.name} · {p.brand.name} · waiting {timeAgo(p.updatedAt).replace(" ago", "")}</div>
                  </div>
                  <ArrowRight size={15} className="mt-1 text-muted" />
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="card card-pad">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[16px] font-bold">Recent activity</h2>
            {can(ctx.topRole, "audit.view") && (
              <Link href="/settings/audit" className="text-[12.5px] font-semibold text-primary">Audit log</Link>
            )}
          </div>
          {activity.length === 0 ? (
            <p className="text-[13px] text-muted">Nothing has happened here yet.</p>
          ) : (
            <ul className="space-y-1">
              {activity.map((a) => (
                <li key={a.id} className="flex gap-3 py-2">
                  {a.actor ? <Initials name={a.actor.name} size={30} /> : <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary"><Send size={14} /></span>}
                  <div className="min-w-0 flex-1 text-[13px] leading-snug">
                    <span className="font-semibold">{a.actor?.name ?? "Publisher"}</span>{" "}
                    <span className="text-ink-2">{(AUDIT_LABELS[a.action] ?? a.action).toLowerCase()}</span>{" "}
                    {typeof a.metadata === "object" && a.metadata && "title" in a.metadata ? <span className="font-medium">&quot;{String(a.metadata.title)}&quot;</span> : null}
                    {typeof a.metadata === "object" && a.metadata && "platform" in a.metadata ? <span className="text-ink-2"> on {PLATFORMS[a.metadata.platform as keyof typeof PLATFORMS]?.label}</span> : null}
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted">
                      {a.brandId && brandNames[a.brandId] && <><BrandDot color={brandNames[a.brandId].color} size={7} /> {brandNames[a.brandId].name} ·</>} {timeAgo(a.at)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between px-6 pb-3 pt-5">
          <div>
            <h2 className="text-[16px] font-bold">Coming up this week</h2>
            <p className="text-[12.5px] text-muted">Times shown in {tz === "Asia/Kolkata" ? "IST" : tz}</p>
          </div>
          <Link href="/posts" className="text-[12.5px] font-semibold text-primary">All posts</Link>
        </div>
        {upcoming.length === 0 ? (
          <EmptyState icon={<CalendarClock size={22} />} title="Nothing scheduled for the next 7 days" body="Gaps hurt reach. Plan something from the calendar." action={<Link href="/posts/new" className="btn btn-primary">Create a post</Link>} />
        ) : (
          <div>
            {upcoming.map((p) => (
              <Link key={p.id} href={`/posts/${p.id}`} className="list-row flex items-center gap-4 px-6 py-3.5">
                <PostThumb asset={p.media[0]?.asset} contentType={p.contentType} color={p.brand.color} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-semibold">{p.title}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
                    <BrandDot color={p.brand.color} size={7} /> {p.brand.name}
                  </div>
                </div>
                <div className="hidden items-center gap-1 sm:flex">
                  {p.variants.map((v) => (
                    <PlatformIcon key={v.id} platform={v.account.platform} size={20} />
                  ))}
                </div>
                <div className="w-[130px] text-right text-[12.5px] font-medium text-ink-2">{fmtDateTime(p.scheduledAt ?? p.variants[0]?.publishAt, p.brand.timezone)}</div>
                <div className="hidden w-[130px] justify-end md:flex">
                  <StatusPill status={postDisplayStatus(p, p.variants)} />
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
