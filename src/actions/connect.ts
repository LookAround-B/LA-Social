"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { AccessError, getAppContext, requireBrand } from "@/lib/access";
import { audit } from "@/lib/audit";
import { TOKEN_KEY_VERSION, decryptSecret, encryptSecret } from "@/lib/crypto";
import { beginTrip } from "@/lib/oauth-state";
import { PROVIDERS, isProvider, redirectUri } from "@/lib/platform-api";
import type { Connection } from "@/lib/platform-api/types";
import { PLATFORMS } from "@/lib/platforms";
import type { ActionResult } from "./posts";

/** ACC-01: send the admin to the platform's own sign-in page. */
export async function startConnect(brandId: string, provider: string): Promise<{ ok: false; error: string }> {
  let url: string;
  try {
    if (!isProvider(provider)) return { ok: false, error: "Unknown platform." };
    const brand = await requireBrand(brandId, "account.manage");
    const p = PROVIDERS[provider];
    if (!p.configured()) return { ok: false, error: `${p.label} isn't set up on this server yet.` };
    const { user } = await getAppContext();
    url = p.authUrl({ redirectUri: redirectUri(provider), state: await beginTrip({ provider, brandId: brand.id, userId: user.id }) });
  } catch (err) {
    if (err instanceof AccessError) return { ok: false, error: err.message };
    throw err;
  }
  redirect(url);
}

/** Saves the accounts the admin ticked. Tokens go straight from one sealed store to another. */
export async function confirmConnect(pendingId: string, keys: string[]): Promise<ActionResult> {
  try {
    const { user } = await getAppContext();
    const pending = await db.pendingConnection.findFirst({ where: { id: pendingId, userId: user.id, expiresAt: { gt: new Date() } } });
    if (!pending) return { ok: false, error: "This sign-in has timed out. Connect again." };
    const brand = await requireBrand(pending.brandId, "account.manage");
    const connection = JSON.parse(decryptSecret(pending.sealed)) as Connection;
    const chosen = connection.targets.filter((t) => keys.includes(`${t.platform}:${t.externalId}`));
    if (!chosen.length) return { ok: false, error: "Pick at least one account." };

    // Every account belongs to exactly one brand (ORG-03).
    const elsewhere = await db.socialAccount.findFirst({
      where: { isSimulated: false, status: { not: "DISCONNECTED" }, brandId: { not: brand.id }, OR: chosen.map((t) => ({ platform: t.platform, externalId: t.externalId })) },
    });
    if (elsewhere) return { ok: false, error: `${elsewhere.displayName} on ${PLATFORMS[elsewhere.platform].label} is already connected to another brand.` };

    let paused = 0;
    for (const t of chosen) {
      const details = {
        displayName: t.displayName,
        handle: t.handle,
        avatarUrl: t.avatarUrl,
        status: "CONNECTED" as const,
        isSimulated: false,
        authorisedBy: connection.authorisedBy,
        scopes: connection.scopes,
        declinedScopes: connection.declined,
        tokenExpiresAt: t.connectionExpiresAt ? new Date(t.connectionExpiresAt) : null,
        lastSyncedAt: new Date(),
        lastError: null,
      };
      const secret = {
        encryptedAccess: encryptSecret(t.accessToken),
        encryptedRefresh: t.refreshToken ? encryptSecret(t.refreshToken) : null,
        accessExpiresAt: t.accessExpiresAt ? new Date(t.accessExpiresAt) : null,
        keyVersion: TOKEN_KEY_VERSION,
      };
      const account = await db.socialAccount.upsert({
        where: { brandId_platform_externalId: { brandId: brand.id, platform: t.platform, externalId: t.externalId } },
        update: details,
        create: { ...details, brandId: brand.id, platform: t.platform, externalId: t.externalId },
      });
      await db.tokenSecret.upsert({ where: { accountId: account.id }, update: secret, create: { accountId: account.id, ...secret } });
      paused += await db.platformVariant.count({ where: { accountId: account.id, status: "PAUSED" } });
      await audit({ actorId: user.id, action: "account.connect", brandId: brand.id, orgId: brand.orgId, targetType: "account", targetId: account.id, metadata: { platform: t.platform, name: t.displayName } });
    }
    await db.pendingConnection.delete({ where: { id: pending.id } });
    revalidatePath("/accounts");
    const n = `${chosen.length} account${chosen.length === 1 ? "" : "s"} connected to ${brand.name}.`;
    return { ok: true, message: paused ? `${n} ${paused} paused post${paused === 1 ? " is" : "s are"} waiting — resume them below.` : n };
  } catch (err) {
    if (err instanceof AccessError) return { ok: false, error: err.message };
    console.error(err);
    return { ok: false, error: "Couldn't save the connection. Try again." };
  }
}

export async function cancelConnect(pendingId: string): Promise<ActionResult> {
  const { user } = await getAppContext();
  await db.pendingConnection.deleteMany({ where: { id: pendingId, userId: user.id } });
  return { ok: true, message: "Nothing was connected." };
}
