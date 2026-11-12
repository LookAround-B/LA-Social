import Link from "next/link";
import type { Platform, Prisma } from "@prisma/client";
import { FileText, Plus, Search } from "lucide-react";
import { db } from "@/lib/db";
import { can, getAppContext } from "@/lib/access";
import { PLATFORMS, PLATFORM_ORDER } from "@/lib/platforms";
import { VARIANT_STATUS, postDisplayStatus } from "@/lib/status";
import { fmtDateTime, timeAgo } from "@/lib/time";
import { BrandDot, EmptyState, PageHeader, PlatformIcon, StatusPill } from "@/components/ui";
import { PostThumb } from "@/components/post-thumb";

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
    <>
      <PageHeader
        title="Posts"
        subtitle="Everything planned, in review and published — the publishing queue for your brands."
        actions={
          canCreate && (
            <Link href="/posts/new" className="btn btn-primary">
              <Plus size={16} /> New post
            </Link>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="segmented">
          {TABS.map((t, i) => (
            <Link key={t.id} href={qs({ tab: t.id })} className="tab flex items-center gap-1.5" data-active={tab === t.id}>
              {t.label}
              {counts[i] > 0 && <span className={tab === t.id ? "text-white/80" : t.id === "failed" ? "font-bold text-danger" : "text-muted"}>{counts[i]}</span>}
            </Link>
          ))}
        </div>
        <form action="/posts" className="relative ml-auto min-w-[220px] flex-1 sm:max-w-[300px]">
          <input type="hidden" name="tab" value={tab} />
          {platform && <input type="hidden" name="platform" value={platform} />}
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input name="q" defaultValue={q} className="input pl-9" placeholder="Search titles and captions" />
        </form>
        <div className="flex gap-1">
          {PLATFORM_ORDER.map((p) => (
            <Link key={p} href={qs({ platform: platform === p ? null : p })} title={`Only ${PLATFORMS[p].label}`} className={platform && platform !== p ? "opacity-35 transition hover:opacity-70" : "transition"}>
              <PlatformIcon platform={p} size={30} />
            </Link>
          ))}
        </div>
      </div>

      <div className="card overflow-hidden">
        {posts.length === 0 ? (
          <EmptyState
            icon={<FileText size={22} />}
            title={q || platform ? "Nothing matches those filters" : tab === "failed" ? "No failures" : "Nothing here yet"}
            body={tab === "failed" ? "Every publish went through." : undefined}
            action={canCreate && tab !== "failed" ? <Link href="/posts/new" className="btn btn-primary">Create a post</Link> : undefined}
          />
        ) : (
          <>
            <div className="list-head hidden grid-cols-[1fr_150px_170px_150px] gap-4 px-6 py-3 md:grid">
              <span>Post</span>
              <span>Platforms</span>
              <span>When</span>
              <span className="text-right">Status</span>
            </div>
            {posts.map((p) => {
              const when = p.status === "COMPLETED" ? (p.variants.find((v) => v.publishedAt)?.publishedAt ?? p.scheduledAt) : (p.scheduledAt ?? p.variants.find((v) => v.publishAt)?.publishAt);
              return (
                <Link key={p.id} href={`/posts/${p.id}`} className="list-row grid grid-cols-[1fr_auto] items-center gap-4 px-6 py-3.5 md:grid-cols-[1fr_150px_170px_150px]">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <PostThumb asset={p.media[0]?.asset} contentType={p.contentType} color={p.brand.color} size={46} />
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] font-semibold">{p.title}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 truncate text-[12px] text-muted">
                        <BrandDot color={p.brand.color} size={7} /> {p.brand.name} · {p.createdBy.name} · edited {timeAgo(p.updatedAt)}
                      </div>
                    </div>
                  </div>
                  <div className="hidden flex-wrap gap-1 md:flex">
                    {p.variants.map((v) => (
                      <span key={v.id} className="relative" title={`${PLATFORMS[v.account.platform].label}: ${VARIANT_STATUS[v.status].label}`}>
                        <PlatformIcon platform={v.account.platform} size={24} />
                        {["FAILED", "PAUSED", "PUBLISHED", "AWAITING_RETRY"].includes(v.status) && (
                          <span
                            className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface"
                            style={{ background: v.status === "PUBLISHED" ? "#16A34A" : v.status === "AWAITING_RETRY" || v.status === "PAUSED" ? "#D97706" : "#DC2626" }}
                          />
                        )}
                      </span>
                    ))}
                  </div>
                  <div className="hidden text-[12.5px] text-ink-2 md:block">{when ? fmtDateTime(when, p.brand.timezone) : <span className="text-muted">Not set</span>}</div>
                  <div className="flex justify-end">
                    <StatusPill status={postDisplayStatus(p, p.variants)} />
                  </div>
                </Link>
              );
            })}
          </>
        )}
      </div>
    </>
  );
}
