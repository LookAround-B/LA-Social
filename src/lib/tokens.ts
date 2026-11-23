import type { Platform } from "@prisma/client";
import { db } from "./db";
import { TOKEN_KEY_VERSION, decryptSecret, encryptSecret } from "./crypto";
import { PlatformError } from "./platform-api/http";
import { PROVIDERS, PROVIDER_FOR } from "./platform-api";

// The only place stored platform tokens are decrypted (ACC-04, PRD §14.1).
// Nothing here is reachable from the browser.

const EARLY_MS = 2 * 60_000;

/** A usable access token, refreshed first if it has lapsed (or `force`, after the platform rejected it). */
export async function accessToken(account: { id: string; platform: Platform }, force = false): Promise<string> {
  const secret = await db.tokenSecret.findUnique({ where: { accountId: account.id } });
  if (!secret) throw new PlatformError("AUTH", "There's no stored sign-in for this account.");
  const lapsed = !!secret.accessExpiresAt && secret.accessExpiresAt.getTime() - Date.now() < EARLY_MS;
  if (!force && !lapsed) return decryptSecret(secret.encryptedAccess);

  const provider = PROVIDERS[PROVIDER_FOR[account.platform]];
  if (!secret.encryptedRefresh || !provider.refresh) throw new PlatformError("AUTH", "The sign-in for this account has expired.");
  const fresh = await provider.refresh(decryptSecret(secret.encryptedRefresh));
  await db.tokenSecret.update({
    where: { accountId: account.id },
    data: {
      encryptedAccess: encryptSecret(fresh.accessToken),
      encryptedRefresh: fresh.refreshToken ? encryptSecret(fresh.refreshToken) : secret.encryptedRefresh,
      accessExpiresAt: fresh.accessExpiresAt,
      keyVersion: TOKEN_KEY_VERSION,
    },
  });
  if (fresh.connectionExpiresAt) await db.socialAccount.update({ where: { id: account.id }, data: { tokenExpiresAt: fresh.connectionExpiresAt } });
  return fresh.accessToken;
}

export async function canRefresh(accountId: string): Promise<boolean> {
  const s = await db.tokenSecret.findUnique({ where: { accountId }, select: { encryptedRefresh: true } });
  return !!s?.encryptedRefresh;
}
