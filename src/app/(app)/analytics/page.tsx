import { BarChart3 } from "lucide-react";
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
    <>
      <PageHeader title="Analytics" subtitle="Cross-platform performance — arriving in Phase 4." />
      <Notice title="Reach, views and engagement need platform API access">
        These come from each platform&apos;s insights API (Instagram Graph, Pages, LinkedIn Community Management, YouTube Analytics), which unlock with the same app approvals as publishing. Until then, here&apos;s what we track ourselves.
      </Notice>
      <div className="mt-[18px] grid grid-cols-1 gap-[18px] sm:grid-cols-2 xl:grid-cols-4">
        {rows.map(({ p, published, failed }) => (
          <div key={p} className="card card-pad">
            <div className="flex items-center gap-2.5">
              <PlatformIcon platform={p} size={28} />
              <span className="text-[14px] font-semibold">{PLATFORMS[p].label}</span>
            </div>
            <div className="mt-4 text-[28px] font-bold tracking-[-1px]">{published}</div>
            <div className="text-[12.5px] text-ink-2">posts published · 30 days</div>
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line-soft pt-3 text-[12px]">
              <div>
                <div className="text-muted">Publish failures</div>
                <div className="font-semibold">{failed}</div>
              </div>
              <div>
                <div className="text-muted">Reach</div>
                <div className="font-semibold text-muted">Not available yet</div>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="card mt-[18px] flex items-center gap-4 p-6 text-[13px] text-ink-2">
        <BarChart3 size={22} className="shrink-0 text-primary" />
        Planned: follower growth, views, reach, impressions, engagement rate (with the formula shown), per-post trends, brand-vs-brand and campaign comparisons, and PDF/Excel export.
      </div>
    </>
  );
}
