import { PlugZap, RefreshCw, Share2, Unplug, Zap } from "lucide-react";
import { db } from "@/lib/db";
import { can, getAppContext } from "@/lib/access";
import { PLATFORMS } from "@/lib/platforms";
import { ACCOUNT_STATUS } from "@/lib/status";
import { fmtDate, timeAgo } from "@/lib/time";
import { PROVIDERS, PROVIDER_FOR } from "@/lib/platform-api";
import { BrandDot, EmptyState, Notice, PageHeader, PlatformIcon, Pill, StatusPill } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { AddSandboxAccount } from "@/components/accounts/add-sandbox";
import { ConnectButton, ConnectPanel, type ConnectOption } from "@/components/accounts/connect-panel";
import { disconnectAccount, reconnectAccount, resumePaused, simulateExpiry, testConnection } from "@/actions/accounts";

export const metadata = { title: "Social accounts" };

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ connect_error?: string }> }) {
  const ctx = await getAppContext();
  const { connect_error } = await searchParams;
  const accounts = await db.socialAccount.findMany({
    where: { brandId: { in: ctx.scopeIds }, status: { not: "DISCONNECTED" } },
    include: { brand: true, _count: { select: { variants: { where: { status: "PAUSED" } } } } },
    orderBy: [{ brand: { name: "asc" } }, { platform: "asc" }],
  });
  const options: ConnectOption[] = [
    { provider: "meta", title: "Facebook & Instagram", detail: "One sign-in covers a brand's Page and the Instagram account linked to it. If Meta asks which Pages, keep earlier ones ticked.", platforms: ["FACEBOOK", "INSTAGRAM"], ready: PROVIDERS.meta.configured(), needs: "Needs META_APP_ID and META_APP_SECRET." },
    { provider: "linkedin", title: "LinkedIn", detail: "Sign in as an admin of the brand's company page.", platforms: ["LINKEDIN"], ready: PROVIDERS.linkedin.configured(), needs: "Needs LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET." },
    { provider: "google", title: "YouTube", detail: "Choose the Google account, then the brand's channel.", platforms: ["YOUTUBE"], ready: PROVIDERS.google.configured(), needs: "Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET." },
  ];
  const hasSandbox = accounts.some((a) => a.isSimulated);
  const manageable = ctx.brands.filter((b) => ctx.scopeIds.includes(b.id) && can(b.role, "account.manage"));

  return (
    <>
      <PageHeader title="Social accounts" subtitle="Each brand's Instagram, Facebook, LinkedIn and YouTube accounts. Tokens are encrypted and never reach the browser." />

      {connect_error && (
        <div className="mb-[18px]">
          <Notice tone="red" title="That didn't connect">{connect_error}</Notice>
        </div>
      )}

      {manageable.length > 0 && (
        <section className="card card-pad">
          <h2 className="text-[16px] font-bold">Connect an account</h2>
          <ConnectPanel brands={manageable.map((b) => ({ id: b.id, name: b.name }))} options={options} />
          <p className="mt-3 text-[12px] text-muted">Posts scheduled to a connected account are published for real. Use a sandbox account to rehearse.</p>
          <AddSandboxAccount brands={manageable.map((b) => ({ id: b.id, name: b.name }))} />
        </section>
      )}

      <div className="mt-[18px] grid grid-cols-1 gap-[18px] md:grid-cols-2 xl:grid-cols-3">
        {accounts.length === 0 && (
          <div className="card md:col-span-2 xl:col-span-3">
            <EmptyState icon={<Share2 size={22} />} title="No accounts connected" body="Connect a real account above, or add a sandbox account to rehearse." />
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
                <span className="text-muted">· checked {a.lastSyncedAt ? timeAgo(a.lastSyncedAt) : "never"}</span>
                {a.tokenExpiresAt && <span className="text-muted">· sign-in lasts until {fmtDate(a.tokenExpiresAt)}</span>}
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
                  {a.status === "NEEDS_RECONNECTION" && !a.isSimulated ? (
                    <ConnectButton brandId={a.brandId} provider={PROVIDER_FOR[a.platform]}>Reconnect</ConnectButton>
                  ) : a.status === "NEEDS_RECONNECTION" ? (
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
      {hasSandbox && (
        <p className="mt-4 text-[12px] text-muted">
          Sandbox accounts only simulate publishing. Put <code>[sim:fail]</code>, <code>[sim:flaky]</code> or <code>[sim:auth]</code> in a caption to rehearse failures.
        </p>
      )}
    </>
  );
}
