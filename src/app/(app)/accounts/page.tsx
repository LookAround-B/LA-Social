import { PlugZap, RefreshCw, Share2, Unplug, Zap } from "lucide-react";
import { db } from "@/lib/db";
import { can, getAppContext } from "@/lib/access";
import { PLATFORMS, PLATFORM_ORDER } from "@/lib/platforms";
import { ACCOUNT_STATUS } from "@/lib/status";
import { timeAgo } from "@/lib/time";
import { BrandDot, EmptyState, Notice, PageHeader, PlatformIcon, Pill, StatusPill } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { AddSandboxAccount } from "@/components/accounts/add-sandbox";
import { disconnectAccount, reconnectAccount, resumePaused, simulateExpiry, testConnection } from "@/actions/accounts";

export const metadata = { title: "Social accounts" };

// Which developer-app credentials each platform's real OAuth needs (see the external requirements PDF).
const LIVE_READY: Record<string, boolean> = {
  INSTAGRAM: !!(process.env.META_APP_ID && process.env.META_APP_SECRET),
  FACEBOOK: !!(process.env.META_APP_ID && process.env.META_APP_SECRET),
  LINKEDIN: !!(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET),
  YOUTUBE: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
};
const NEEDS: Record<string, string> = {
  INSTAGRAM: "Meta developer app + app review",
  FACEBOOK: "Meta developer app + app review",
  LINKEDIN: "LinkedIn Community Management API access",
  YOUTUBE: "Google Cloud OAuth client + YouTube API audit",
};

export default async function AccountsPage() {
  const ctx = await getAppContext();
  const accounts = await db.socialAccount.findMany({
    where: { brandId: { in: ctx.scopeIds }, status: { not: "DISCONNECTED" } },
    include: { brand: true, _count: { select: { variants: { where: { status: "PAUSED" } } } } },
    orderBy: [{ brand: { name: "asc" } }, { platform: "asc" }],
  });
  const manageable = ctx.brands.filter((b) => ctx.scopeIds.includes(b.id) && can(b.role, "account.manage"));

  return (
    <>
      <PageHeader title="Social accounts" subtitle="Each brand's Instagram, Facebook, LinkedIn and YouTube accounts. Tokens are encrypted and never reach the browser." />

      <Notice tone="amber" title="Live publishing is waiting on platform approvals (Phase 0)">
        Until Meta, LinkedIn and Google approve our developer apps, use <strong>sandbox accounts</strong> to run the whole workflow — drafts, approvals, scheduling and the publisher — without posting anything publicly. Put <code className="rounded bg-black/5 px-1">[sim:fail]</code>, <code className="rounded bg-black/5 px-1">[sim:flaky]</code> or <code className="rounded bg-black/5 px-1">[sim:auth]</code> in a caption to rehearse failures.
      </Notice>

      {manageable.length > 0 && (
        <section className="card card-pad mt-[18px]">
          <h2 className="text-[16px] font-bold">Connect an account</h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {PLATFORM_ORDER.map((p) => (
              <div key={p} className="rounded-[14px] border border-line p-4">
                <div className="flex items-center gap-2.5">
                  <PlatformIcon platform={p} size={30} />
                  <div>
                    <div className="text-[13.5px] font-semibold">{PLATFORMS[p].label}</div>
                    <div className="text-[11.5px] text-muted">{PLATFORMS[p].accountType}</div>
                  </div>
                </div>
                <button className="btn btn-outline btn-sm mt-3 w-full" disabled title={LIVE_READY[p] ? "OAuth flow ships with the platform integration" : `Needs: ${NEEDS[p]}`}>
                  Connect with {PLATFORMS[p].label}
                </button>
                <p className="mt-1.5 text-[11px] text-muted">{LIVE_READY[p] ? "Credentials configured — OAuth flow pending." : `Needs ${NEEDS[p]}.`}</p>
              </div>
            ))}
          </div>
          <AddSandboxAccount brands={manageable.map((b) => ({ id: b.id, name: b.name }))} />
        </section>
      )}

      <div className="mt-[18px] grid grid-cols-1 gap-[18px] md:grid-cols-2 xl:grid-cols-3">
        {accounts.length === 0 && (
          <div className="card md:col-span-2 xl:col-span-3">
            <EmptyState icon={<Share2 size={22} />} title="No accounts connected" body="Add a sandbox account above to start planning, or connect real accounts once platform access is approved." />
          </div>
        )}
        {accounts.map((a) => {
          const manage = can(ctx.brands.find((b) => b.id === a.brandId)?.role, "account.manage");
          const declined = a.declinedScopes;
          return (
            <article key={a.id} className={`card card-pad ${a.status === "NEEDS_RECONNECTION" ? "border-red-200 dark:border-red-900/60" : ""}`}>
              <div className="flex items-start gap-3">
                <PlatformIcon platform={a.platform} size={42} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14.5px] font-bold">{a.displayName}</div>
                  <div className="truncate text-[12px] text-muted">{a.handle ?? PLATFORMS[a.platform].accountType}</div>
                </div>
                <StatusPill status={ACCOUNT_STATUS[a.status]} />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
                <span className="flex items-center gap-1.5">
                  <BrandDot color={a.brand.color} size={7} /> {a.brand.name}
                </span>
                {a.isSimulated && <Pill tone="slate" dot={false}>Sandbox</Pill>}
                <span className="text-muted">· synced {a.lastSyncedAt ? timeAgo(a.lastSyncedAt) : "never"}</span>
              </div>
              {a.lastError && a.status !== "CONNECTED" && <p className="mt-3 rounded-[10px] bg-red-50 px-3 py-2 text-[12.5px] text-red-800 dark:bg-red-950/40 dark:text-red-200">{a.lastError}</p>}
              <div className="mt-3">
                <div className="eyebrow mb-1.5">Permissions</div>
                <div className="flex flex-wrap gap-1">
                  {a.scopes.map((s) => (
                    <span key={s} className="rounded-md border border-line bg-surface-alt px-1.5 py-0.5 font-mono text-[10.5px] text-ink-2">
                      {s}
                    </span>
                  ))}
                  {declined.map((s) => (
                    <span key={s} className="rounded-md border border-red-200 bg-red-50 px-1.5 py-0.5 font-mono text-[10.5px] text-red-700" title="Declined during sign-in">
                      ✕ {s}
                    </span>
                  ))}
                </div>
              </div>
              {manage && (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-line-soft pt-4">
                  {a.status === "NEEDS_RECONNECTION" ? (
                    <ActionButton action={reconnectAccount.bind(null, a.id)} className="btn btn-primary btn-sm">
                      <PlugZap size={13} /> Reconnect
                    </ActionButton>
                  ) : (
                    <ActionButton action={testConnection.bind(null, a.id)} className="btn btn-outline btn-sm">
                      <Zap size={13} /> Test
                    </ActionButton>
                  )}
                  {a.status === "CONNECTED" && a._count.variants > 0 && (
                    <ActionButton action={resumePaused.bind(null, a.id)} className="btn btn-primary btn-sm">
                      <RefreshCw size={13} /> Resume {a._count.variants} paused
                    </ActionButton>
                  )}
                  {a.isSimulated && a.status === "CONNECTED" && (
                    <ActionButton action={simulateExpiry.bind(null, a.id)} confirm="Expire this sandbox account's token? Its scheduled posts will pause." className="btn btn-ghost btn-sm" title="Rehearse the expired-token flow">
                      Expire token
                    </ActionButton>
                  )}
                  <ActionButton action={disconnectAccount.bind(null, a.id)} confirm={`Disconnect ${a.displayName}? Scheduled posts for it will pause and its tokens are deleted.`} className="btn btn-danger btn-sm ml-auto">
                    <Unplug size={13} /> Disconnect
                  </ActionButton>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
