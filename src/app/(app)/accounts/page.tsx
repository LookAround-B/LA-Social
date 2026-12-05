import { AppIcon } from "@/components/app-icon";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Code } from "@astryxdesign/core/Code";
import { Divider } from "@astryxdesign/core/Divider";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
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
import { StackItem } from "@astryxdesign/core/Stack";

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
    <VStack gap={6}>
      <PageHeader title="Social accounts" subtitle="Each brand's Instagram, Facebook, LinkedIn and YouTube accounts. Tokens are encrypted and never reach the browser." />

      {connect_error && (
        <Notice tone="red" title="That didn't connect">
          {connect_error}
        </Notice>
      )}

      {manageable.length > 0 && (
        <Card>
          <VStack gap={4}>
            <Heading level={2}>Connect an account</Heading>
            <ConnectPanel brands={manageable.map((b) => ({ id: b.id, name: b.name }))} options={options} />
            <Text type="supporting">Posts scheduled to a connected account are published for real. Use a sandbox account to rehearse.</Text>
            <AddSandboxAccount brands={manageable.map((b) => ({ id: b.id, name: b.name }))} />
          </VStack>
        </Card>
      )}

      {accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<AppIcon name="Share2" size="lg" />} title="No accounts connected" body="Connect a real account above, or add a sandbox account to rehearse." />
        </Card>
      ) : (
        <Grid columns={{ minWidth: 320, max: 3 }} gap={4}>
          {accounts.map((a) => {
            const manage = can(ctx.brands.find((b) => b.id === a.brandId)?.role, "account.manage");
            const declined = a.declinedScopes;
            return (
              <Card key={a.id} variant={a.status === "NEEDS_RECONNECTION" ? "red" : "default"}>
                <VStack gap={3}>
                  <HStack gap={3} align="start">
                    <PlatformIcon platform={a.platform} size={42} />
                    <StackItem size="fill"><VStack gap={0}>
                      <Text weight="bold" maxLines={1}>
                        {a.displayName}
                      </Text>
                      <Text type="supporting" maxLines={1}>
                        {a.handle ?? PLATFORMS[a.platform].accountType}
                      </Text>
                    </VStack></StackItem>
                    <StatusPill status={ACCOUNT_STATUS[a.status]} />
                  </HStack>
                  <HStack gap={2} align="center" wrap="wrap">
                    <HStack gap={1.5} align="center">
                      <BrandDot color={a.brand.color} size={7} />
                      <Text type="supporting">{a.brand.name}</Text>
                    </HStack>
                    {a.isSimulated && <Pill tone="slate">Sandbox</Pill>}
                    <Text type="supporting">· checked {a.lastSyncedAt ? timeAgo(a.lastSyncedAt) : "never"}</Text>
                    {a.tokenExpiresAt && <Text type="supporting">· sign-in lasts until {fmtDate(a.tokenExpiresAt)}</Text>}
                  </HStack>
                  {a.lastError && a.status !== "CONNECTED" && <Banner status="error" title={a.lastError} />}
                  <VStack gap={1.5}>
                    <Text type="supporting" weight="semibold">
                      Permissions
                    </Text>
                    <HStack gap={1} wrap="wrap">
                      {a.scopes.map((s) => (
                        <Token key={s} size="sm" label={s} />
                      ))}
                      {declined.map((s) => (
                        <Token key={s} size="sm" color="red" label={`✕ ${s}`} description="Declined during sign-in" />
                      ))}
                    </HStack>
                  </VStack>
                  {manage && (
                    <>
                      <Divider />
                      <HStack gap={2} wrap="wrap">
                        {a.status === "NEEDS_RECONNECTION" && !a.isSimulated ? (
                          <ConnectButton brandId={a.brandId} provider={PROVIDER_FOR[a.platform]} label="Reconnect" />
                        ) : a.status === "NEEDS_RECONNECTION" ? (
                          <ActionButton action={reconnectAccount.bind(null, a.id)} variant="primary" size="sm" label="Reconnect" icon={<AppIcon name="PlugZap" size="xsm" />} />
                        ) : (
                          <ActionButton action={testConnection.bind(null, a.id)} size="sm" label="Test" icon={<AppIcon name="Zap" size="xsm" />} />
                        )}
                        {a.status === "CONNECTED" && a._count.variants > 0 && (
                          <ActionButton action={resumePaused.bind(null, a.id)} variant="primary" size="sm" label={`Resume ${a._count.variants} paused`} icon={<AppIcon name="RefreshCw" size="xsm" />} />
                        )}
                        {a.isSimulated && a.status === "CONNECTED" && (
                          <ActionButton
                            action={simulateExpiry.bind(null, a.id)}
                            confirm="Expire this sandbox account's token? Its scheduled posts will pause."
                            variant="ghost"
                            size="sm"
                            label="Expire token"
                            title="Rehearse the expired-token flow"
                          />
                        )}
                        <StackItem size="fill" />
                          <ActionButton
                            action={disconnectAccount.bind(null, a.id)}
                            confirm={`Disconnect ${a.displayName}? Scheduled posts for it will pause and its tokens are deleted.`}
                            variant="destructive"
                            size="sm"
                            label="Disconnect"
                            icon={<AppIcon name="Unplug" size="xsm" />}
                          />
                      </HStack>
                    </>
                  )}
                </VStack>
              </Card>
            );
          })}
        </Grid>
      )}
      {hasSandbox && (
        <Text type="supporting">
          Sandbox accounts only simulate publishing. Put <Code>[sim:fail]</Code>, <Code>[sim:flaky]</Code> or <Code>[sim:auth]</Code> in a caption to rehearse failures.
        </Text>
      )}
    </VStack>
  );
}
