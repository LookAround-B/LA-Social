import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { can, getAppContext } from "@/lib/access";
import { decryptSecret } from "@/lib/crypto";
import { PROVIDERS, isProvider } from "@/lib/platform-api";
import type { Connection } from "@/lib/platform-api/types";
import { List, ListItem } from "@astryxdesign/core/List";
import { VStack } from "@astryxdesign/core/VStack";
import { Notice, PageHeader } from "@/components/ui";
import { PickAccounts, type Choice } from "@/components/accounts/pick-accounts";

export const metadata = { title: "Choose accounts" };

export default async function ChooseAccountsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getAppContext();
  const pending = await db.pendingConnection.findFirst({ where: { id, userId: ctx.user.id } });
  if (!pending || pending.expiresAt < new Date()) redirect(`/accounts?${new URLSearchParams({ connect_error: "That sign-in has timed out. Start again from here." })}`);
  const brand = ctx.brands.find((b) => b.id === pending.brandId);
  if (!brand || !can(brand.role, "account.manage") || !isProvider(pending.provider)) notFound();

  const connection = JSON.parse(decryptSecret(pending.sealed)) as Connection;
  const taken = await db.socialAccount.findMany({
    where: { isSimulated: false, status: { not: "DISCONNECTED" }, OR: connection.targets.map((t) => ({ platform: t.platform, externalId: t.externalId })) },
    select: { platform: true, externalId: true, brandId: true },
  });
  // Only what the picker needs: tokens stay on the server.
  const choices: Choice[] = connection.targets.map((t) => {
    const existing = taken.find((x) => x.platform === t.platform && x.externalId === t.externalId);
    return {
      key: `${t.platform}:${t.externalId}`,
      platform: t.platform,
      name: t.displayName,
      handle: t.handle,
      avatarUrl: t.avatarUrl,
      state: !existing ? "new" : existing.brandId === brand.id ? "reconnect" : "other",
    };
  });

  return (
    <VStack gap={5} maxWidth={760}>
      <PageHeader title={`Which accounts belong to ${brand.name}?`} subtitle={`Signed in to ${PROVIDERS[pending.provider].label}. Tick only this brand's accounts — each one can belong to a single brand.`} />
      {connection.declined.length > 0 && (
        <Notice tone="amber" title="Some permissions weren't granted">
          {connection.declined.join(", ")}. Publishing may fail until you connect again and allow them.
        </Notice>
      )}
      {connection.notes.length > 0 && (
        <Notice title="Notes from the platform">
          <List listStyle="disc" density="compact">
            {connection.notes.slice(0, 8).map((n) => (
              <ListItem key={n} label={n} />
            ))}
          </List>
        </Notice>
      )}
      <PickAccounts pendingId={id} choices={choices} brandName={brand.name} />
    </VStack>
  );
}
