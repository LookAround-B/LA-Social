"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { AccessError, getAppContext, requireBrand } from "@/lib/access";
import { audit } from "@/lib/audit";
import { PLATFORMS } from "@/lib/platforms";
import { adapterFor } from "@/lib/publishing/adapters";
import { markNeedsReconnection } from "@/lib/publishing/engine";
import { PlatformError } from "@/lib/platform-api/http";
import type { ActionResult } from "./posts";

async function safely<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AccessError) return { ok: false, error: err.message };
    console.error(err);
    return { ok: false, error: "That didn't work. Try again." };
  }
}

const SANDBOX_SCOPES = {
  INSTAGRAM: ["instagram_business_basic", "instagram_business_content_publish"],
  FACEBOOK: ["pages_show_list", "pages_manage_posts", "pages_read_engagement"],
  LINKEDIN: ["w_organization_social", "r_organization_social"],
  YOUTUBE: ["youtube.upload", "youtube.readonly"],
} as const;

const SandboxInput = z.object({
  brandId: z.string().min(1),
  platform: z.enum(["INSTAGRAM", "FACEBOOK", "LINKEDIN", "YOUTUBE"]),
  displayName: z.string().trim().min(1, "Name the account.").max(80),
  handle: z.string().trim().max(80).optional(),
});

/** Sandbox accounts publish through the simulated adapter — for rehearsing the workflow before platform approval. */
export async function addSandboxAccount(raw: z.infer<typeof SandboxInput>): Promise<ActionResult> {
  return safely(async () => {
    const parsed = SandboxInput.safeParse(raw);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
    const input = parsed.data;
    const ctx = await getAppContext();
    const brand = await requireBrand(input.brandId, "account.manage");
    const account = await db.socialAccount.create({
      data: {
        brandId: brand.id,
        platform: input.platform,
        externalId: `sandbox-${input.platform.toLowerCase()}-${Date.now().toString(36)}`,
        displayName: input.displayName,
        handle: input.handle || null,
        isSimulated: true,
        scopes: [...SANDBOX_SCOPES[input.platform]],
        lastSyncedAt: new Date(),
      },
    });
    await audit({ actorId: ctx.user.id, action: "account.connect", brandId: brand.id, targetType: "account", targetId: account.id, metadata: { platform: input.platform, name: input.displayName, sandbox: true } });
    revalidatePath("/accounts");
    return { ok: true, message: `Sandbox ${PLATFORMS[input.platform].label} account added to ${brand.name}.` };
  });
}

async function loadAccount(id: string) {
  const account = await db.socialAccount.findUnique({ where: { id } });
  if (!account) throw new AccessError("That account no longer exists.");
  await requireBrand(account.brandId, "account.manage");
  return account;
}

/** ACC-03: test connection on demand. */
export async function testConnection(id: string): Promise<ActionResult> {
  return safely(async () => {
    const account = await loadAccount(id);
    if (account.status !== "CONNECTED") return { ok: false, error: "Reconnect this account first." };
    try {
      const profile = await adapterFor(account).verify(account);
      await db.socialAccount.update({ where: { id }, data: { ...profile, lastSyncedAt: new Date(), lastError: null } });
    } catch (err) {
      if (!(err instanceof PlatformError)) throw err;
      if (err.errorClass === "AUTH") {
        await markNeedsReconnection(id, err.message);
        revalidatePath("/accounts");
        return { ok: false, error: `${PLATFORMS[account.platform].label} rejected the sign-in: ${err.message} Reconnect it.` };
      }
      return { ok: false, error: `${PLATFORMS[account.platform].label}: ${err.message}` };
    }
    revalidatePath("/accounts");
    return { ok: true, message: `${account.displayName} responded — connection is healthy.` };
  });
}

export async function disconnectAccount(id: string): Promise<ActionResult> {
  return safely(async () => {
    const ctx = await getAppContext();
    const account = await loadAccount(id);
    const paused = await db.platformVariant.updateMany({
      where: { accountId: id, status: { in: ["SCHEDULED", "QUEUED", "AWAITING_RETRY"] } },
      data: { status: "PAUSED", lastError: "The account was disconnected." },
    });
    await db.$transaction([
      db.socialAccount.update({ where: { id }, data: { status: "DISCONNECTED" } }),
      // Tokens are deleted on disconnect (PRD §14.2). The grant isn't revoked at the platform: one person's
      // grant can cover several brands' accounts, and revoking it would cut those off too.
      db.tokenSecret.deleteMany({ where: { accountId: id } }),
    ]);
    await audit({ actorId: ctx.user.id, action: "account.disconnect", brandId: account.brandId, targetType: "account", targetId: id, metadata: { platform: account.platform, name: account.displayName } });
    revalidatePath("/accounts");
    return { ok: true, message: paused.count ? `Disconnected. ${paused.count} scheduled post${paused.count === 1 ? " is" : "s are"} paused.` : "Disconnected." };
  });
}

export async function reconnectAccount(id: string): Promise<ActionResult> {
  return safely(async () => {
    const ctx = await getAppContext();
    const account = await loadAccount(id);
    if (!account.isSimulated) return { ok: false, error: "Reconnect this account by signing in to the platform again." };
    await db.socialAccount.update({ where: { id }, data: { status: "CONNECTED", lastError: null, lastSyncedAt: new Date() } });
    await audit({ actorId: ctx.user.id, action: "account.reconnect", brandId: account.brandId, targetType: "account", targetId: id, metadata: { platform: account.platform, name: account.displayName } });
    const paused = await db.platformVariant.count({ where: { accountId: id, status: "PAUSED" } });
    revalidatePath("/accounts");
    return { ok: true, message: paused ? `Reconnected. ${paused} paused post${paused === 1 ? " is" : "s are"} waiting — resume them below.` : "Reconnected." };
  });
}

/** PRD §9.4: after reconnecting, offer to resume what was paused. Overdue ones go out right away. */
export async function resumePaused(id: string): Promise<ActionResult> {
  return safely(async () => {
    const ctx = await getAppContext();
    const account = await loadAccount(id);
    if (account.status !== "CONNECTED") return { ok: false, error: "Reconnect the account first." };
    const paused = await db.platformVariant.findMany({ where: { accountId: id, status: "PAUSED" }, include: { post: true } });
    const soon = new Date(Date.now() + 60_000);
    let resumed = 0;
    for (const v of paused) {
      if (v.post.status !== "SCHEDULED" && v.post.status !== "COMPLETED") continue;
      await db.platformVariant.update({
        where: { id: v.id },
        data: { status: "SCHEDULED", lastError: null, lastErrorClass: null, attempts: 0, publishAt: !v.publishAt || v.publishAt < soon ? soon : v.publishAt },
      });
      if (v.post.status === "COMPLETED") await db.post.update({ where: { id: v.postId }, data: { status: "SCHEDULED" } });
      resumed++;
    }
    await audit({ actorId: ctx.user.id, action: "variant.retry", brandId: account.brandId, targetType: "account", targetId: id, metadata: { resumed } });
    revalidatePath("/accounts");
    revalidatePath("/calendar");
    return { ok: true, message: `${resumed} post${resumed === 1 ? "" : "s"} resumed. Anything overdue publishes within a minute or two.` };
  });
}

/** Sandbox only: rehearse the expired-token flow (PRD §9.4, MVP acceptance criteria). */
export async function simulateExpiry(id: string): Promise<ActionResult> {
  return safely(async () => {
    const account = await loadAccount(id);
    if (!account.isSimulated) return { ok: false, error: "Only sandbox accounts can be expired on purpose." };
    await markNeedsReconnection(id, "The access token expired (simulated).");
    revalidatePath("/accounts");
    return { ok: true, message: "Token expired. Scheduled posts for this account are paused and admins were notified." };
  });
}
