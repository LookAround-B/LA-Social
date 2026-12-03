import type { ErrorClass, Prisma, VariantStatus } from "@prisma/client";
import { db } from "../db";
import { audit } from "../audit";
import { notifyBrandAdmins, notifyUsers } from "../notify";
import { PLATFORMS } from "../platforms";
import { PlatformError } from "../platform-api/http";
import { adapterFor, type Existing, type PublishContext, type PublishResult } from "./adapters";

// The publisher (PRD §10.2). Postgres is the source of truth: each variant's
// publishAt + status drive everything, and a run is safe to repeat or to
// overlap with another run.
//
//   1. reclaim   PUBLISHING rows whose lease expired (a crashed run) → QUEUED
//   2. promote   SCHEDULED rows that are due → QUEUED (or PAUSED / late)
//   3. publish   claim each QUEUED row with compare-and-set, call the adapter
//   4. poll      claim each SUBMITTED row and ask the platform: live or errored?
//
// Whenever an earlier attempt ended unclearly (crash, timeout, 5xx), steps 3
// and 4 look for the post on the platform first and only post if it isn't there.
//
// On Vercel this runs from /api/cron/publish every minute.

const LEASE_MS = 10 * 60_000; // longer than any run can live, so a claim can't be taken while its upload is still going
const LATE_THRESHOLD_MS = 60 * 60_000; // PUB-09: flag posts more than 60 min late
const PROCESSING_TIMEOUT_MS = 2 * 60 * 60_000; // PUB-05
const POLL_EVERY_MS = 30_000;
const MAX_INTERRUPTIONS = 5;
const MAX_POLL_ERRORS = 5;
const TIME_BUDGET_MS = 240_000; // stay well inside the 300s function limit
const BATCH = 25;

// Default retry policy (PRD §10.2, "to be tuned").
const RETRY: Record<ErrorClass, { max: number; baseSec: number }> = {
  TRANSIENT: { max: 5, baseSec: 60 },
  RATE_LIMITED: { max: 6, baseSec: 300 },
  UNKNOWN: { max: 3, baseSec: 120 },
  AUTH: { max: 0, baseSec: 0 },
  VALIDATION: { max: 0, baseSec: 0 },
  LATE: { max: 0, baseSec: 0 },
};

export const FINAL_STATES: VariantStatus[] = ["PUBLISHED", "FAILED", "CANCELLED"];

export type RunSummary = {
  promoted: number;
  paused: number;
  late: number;
  published: number;
  submitted: number;
  retrying: number;
  failed: number;
  reclaimed: number;
  polled: number;
};

function backoffMs(cls: ErrorClass, attempt: number, retryAfterSec?: number) {
  if (retryAfterSec) return retryAfterSec * 1000;
  const base = RETRY[cls].baseSec * 1000 * 2 ** Math.max(0, attempt - 1);
  const capped = Math.min(base, 60 * 60_000);
  return Math.round(capped * (0.8 + Math.random() * 0.4)); // ±20% jitter
}

const variantInclude = {
  account: true,
  post: { include: { media: { include: { asset: true }, orderBy: { position: "asc" as const } } } },
} satisfies Prisma.PlatformVariantInclude;

type LoadedVariant = Prisma.PlatformVariantGetPayload<{ include: typeof variantInclude }>;

function contextFor(v: LoadedVariant): PublishContext {
  return {
    variant: v,
    post: v.post,
    account: v.account,
    media: v.post.media.filter((m) => m.role === "media").map((m) => m.asset),
    thumbnail: v.post.media.find((m) => m.role === "thumbnail")?.asset ?? null,
    caption: v.caption ?? v.post.baseCaption,
    title: v.title ?? null,
    description: v.description ?? v.caption ?? v.post.baseCaption,
  };
}

export async function runPublisher(trigger: "cron" | "manual" | "retry" = "cron"): Promise<RunSummary> {
  const started = Date.now();
  const run = await db.jobRun.create({ data: { job: "publisher", summary: { trigger } } });
  const s: RunSummary = { promoted: 0, paused: 0, late: 0, published: 0, submitted: 0, retrying: 0, failed: 0, reclaimed: 0, polled: 0 };
  try {
    await reclaim(s);
    await promote(s);
    await publishQueued(s, started);
    await pollSubmitted(s, started);
    await db.jobRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: true, summary: { trigger, ...s } } });
  } catch (err) {
    await db.jobRun.update({
      where: { id: run.id },
      data: { finishedAt: new Date(), ok: false, summary: { trigger, ...s, error: err instanceof Error ? err.message : String(err) } },
    });
    throw err;
  }
  return s;
}

async function reclaim(s: RunSummary) {
  const stuck = await db.platformVariant.findMany({ where: { status: "PUBLISHING", leaseUntil: { lt: new Date() } }, include: variantInclude, take: BATCH });
  for (const v of stuck) {
    s.reclaimed++;
    if (v.attempts >= MAX_INTERRUPTIONS) {
      await apply(v, { kind: "error", errorClass: "UNKNOWN", message: "Publishing was interrupted too many times. Check the account before retrying." }, s, true);
      continue;
    }
    await db.platformVariant.updateMany({ where: { id: v.id, status: "PUBLISHING", leaseUntil: v.leaseUntil }, data: { status: "QUEUED", leaseUntil: null } });
  }
}

/**
 * Looks for the post on the platform when an earlier attempt ended unclearly
 * (PUB-08). Undefined means nothing is in doubt. Throws if it can't tell —
 * the caller must then not post.
 */
async function alreadyThere(v: LoadedVariant, polling: boolean): Promise<Existing | null | undefined> {
  const doubts = await db.publishLog.findMany({
    where: {
      variantId: v.id,
      OR: [
        { endedAt: null },
        { errorClass: { in: ["TRANSIENT", "UNKNOWN"] } },
        // Starting over after an upload was already handed in, for example when the sign-in lapsed while it processed.
        ...(polling ? [] : [{ outcome: "submitted" }]),
      ],
    },
    orderBy: { startedAt: "asc" },
  });
  if (!doubts.length) return undefined;
  const adapter = adapterFor(v.account);
  const ctx = contextFor(v);
  // Match what was sent at the time, even if the caption was edited since.
  const sent = doubts.map((l) => (l.requestSummary as { text?: unknown } | null)?.text).filter((t): t is string => typeof t === "string");
  return adapter.findExisting(ctx, { since: new Date(doubts[0].startedAt.getTime() - 60_000), texts: [...new Set([...sent, adapter.fingerprint(ctx)])] });
}

/** True when the variant is settled: found live, or held back because we couldn't check. */
async function settledByCheck(v: LoadedVariant, s: RunSummary, polling: boolean): Promise<boolean> {
  let found: Existing | null | undefined;
  try {
    found = await alreadyThere(v, polling);
  } catch (err) {
    if (!(err instanceof PlatformError)) throw err;
    const message = `Couldn't check whether the last attempt went through, so nothing was posted again. ${err.message}`;
    if (polling && err.errorClass !== "AUTH") {
      await db.platformVariant.update({ where: { id: v.id }, data: { nextAttemptAt: new Date(Date.now() + POLL_EVERY_MS), lastError: message, lastErrorClass: "TRANSIENT" } });
    } else {
      await apply(v, { kind: "error", errorClass: err.errorClass === "AUTH" ? "AUTH" : "TRANSIENT", message, retryAfterSec: err.retryAfterSec }, s);
    }
    return true;
  }
  if (!found) return false;
  await markPublished(v, found.platformPostId, found.permalink);
  s.published++;
  return true;
}

async function promote(s: RunSummary) {
  const now = new Date();
  const due = await db.platformVariant.findMany({
    where: { status: "SCHEDULED", publishAt: { lte: now }, post: { status: "SCHEDULED" } },
    include: { account: true, post: { select: { id: true, title: true, brandId: true, createdById: true } } },
    take: 200,
  });
  for (const v of due) {
    if (v.account.status !== "CONNECTED") {
      // PRD §9.4: paused and highlighted, never silently failed.
      await db.platformVariant.updateMany({ where: { id: v.id, status: "SCHEDULED" }, data: { status: "PAUSED", lastError: "The account needs reconnecting before this can publish." } });
      s.paused++;
    } else if (now.getTime() - v.publishAt!.getTime() > LATE_THRESHOLD_MS) {
      const mins = Math.round((now.getTime() - v.publishAt!.getTime()) / 60_000);
      const updated = await db.platformVariant.updateMany({
        where: { id: v.id, status: "SCHEDULED" },
        data: { status: "FAILED", lastErrorClass: "LATE", lastError: `Missed its publish time by ${mins} minutes. Nothing was posted — retry to publish now.` },
      });
      if (updated.count) {
        await notifyUsers([v.post.createdById], { type: "post.failed", title: `"${v.post.title}" missed its slot on ${PLATFORMS[v.account.platform].label}`, body: "Confirm to publish it now.", link: `/posts/${v.post.id}`, brandId: v.post.brandId });
        await completeIfDone(v.post.id);
      }
      s.late++;
    } else {
      const updated = await db.platformVariant.updateMany({ where: { id: v.id, status: "SCHEDULED" }, data: { status: "QUEUED" } });
      s.promoted += updated.count;
    }
  }
  const retries = await db.platformVariant.updateMany({ where: { status: "AWAITING_RETRY", nextAttemptAt: { lte: now } }, data: { status: "QUEUED" } });
  s.promoted += retries.count;
}

async function publishQueued(s: RunSummary, started: number) {
  const queued = await db.platformVariant.findMany({ where: { status: "QUEUED" }, orderBy: { publishAt: "asc" }, select: { id: true }, take: BATCH });
  for (const { id } of queued) {
    if (Date.now() - started > TIME_BUDGET_MS) break;
    // Claim before publish: only one run can move a row from QUEUED.
    const claimed = await db.platformVariant.updateMany({
      where: { id, status: "QUEUED" },
      data: { status: "PUBLISHING", leaseUntil: new Date(Date.now() + LEASE_MS), attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) continue;
    const v = await db.platformVariant.findUniqueOrThrow({ where: { id }, include: variantInclude });
    if (await settledByCheck(v, s, false)) continue;
    const result = await attempt(v, "publish");
    await apply(v, result, s);
  }
}

async function pollSubmitted(s: RunSummary, started: number) {
  const now = new Date();
  const waiting = await db.platformVariant.findMany({ where: { status: "SUBMITTED", nextAttemptAt: { lte: now } }, select: { id: true, nextAttemptAt: true }, take: BATCH });
  for (const w of waiting) {
    if (Date.now() - started > TIME_BUDGET_MS) break;
    // Claim: on some platforms the poll is what makes the post public, so two runs must never do it at once.
    const claimed = await db.platformVariant.updateMany({
      where: { id: w.id, status: "SUBMITTED", nextAttemptAt: w.nextAttemptAt },
      data: { nextAttemptAt: new Date(Date.now() + LEASE_MS) },
    });
    if (claimed.count !== 1) continue;
    const v = await db.platformVariant.findUniqueOrThrow({ where: { id: w.id }, include: variantInclude });
    s.polled++;
    if (await settledByCheck(v, s, true)) continue;

    const result = await attempt(v, "status");
    if (result.kind === "submitted") {
      const firstSubmit = await db.publishLog.findFirst({ where: { variantId: v.id, attempt: v.attempts, outcome: "submitted" }, orderBy: { startedAt: "asc" } });
      if (firstSubmit && now.getTime() - firstSubmit.startedAt.getTime() > PROCESSING_TIMEOUT_MS) {
        await apply(v, { kind: "error", errorClass: "UNKNOWN", message: "The platform is still processing this upload after 2 hours." }, s, true);
      } else {
        await db.platformVariant.update({ where: { id: v.id }, data: { platformPostId: result.platformPostId, nextAttemptAt: new Date(Date.now() + POLL_EVERY_MS) } });
      }
      continue;
    }
    if (result.kind === "error" && ["TRANSIENT", "RATE_LIMITED", "UNKNOWN"].includes(result.errorClass)) {
      // The upload is safe on the platform: keep asking rather than starting over.
      const errors = await db.publishLog.count({ where: { variantId: v.id, attempt: v.attempts, outcome: "error" } });
      if (errors < MAX_POLL_ERRORS) {
        const wait = result.retryAfterSec ? result.retryAfterSec * 1000 : POLL_EVERY_MS * 2 ** errors;
        await db.platformVariant.update({ where: { id: v.id }, data: { nextAttemptAt: new Date(Date.now() + wait), lastError: result.message, lastErrorClass: result.errorClass } });
        continue;
      }
    }
    await apply(v, result, s, result.kind === "error");
  }
}

async function attempt(v: LoadedVariant, mode: "publish" | "status"): Promise<PublishResult> {
  const ctx = contextFor(v);
  const adapter = adapterFor(v.account);
  const log = await db.publishLog.create({
    data: {
      variantId: v.id,
      attempt: v.attempts,
      outcome: mode === "publish" ? "started" : "polling",
      requestSummary: { mode, platform: v.account.platform, format: v.format, media: ctx.media.length, text: adapter.fingerprint(ctx), simulated: v.account.isSimulated },
    },
  });
  let result: PublishResult;
  try {
    result = mode === "publish" ? await adapter.publish(ctx) : await adapter.getStatus(ctx);
  } catch (err) {
    result = { kind: "error", errorClass: "UNKNOWN", message: err instanceof Error ? err.message : String(err) };
  }
  await db.publishLog.update({
    where: { id: log.id },
    data: {
      endedAt: new Date(),
      outcome: result.kind,
      errorClass: result.kind === "error" ? result.errorClass : null,
      message: result.kind === "error" ? result.message : result.kind === "published" ? (result.warning ?? null) : null,
      response: result.raw === undefined ? undefined : (result.raw as Prisma.InputJsonValue),
    },
  });
  return result;
}

async function apply(v: LoadedVariant, r: PublishResult, s: RunSummary, final = false) {
  if (r.kind === "published") {
    await markPublished(v, r.platformPostId, r.permalink, r.warning);
    s.published++;
    return;
  }
  if (r.kind === "submitted") {
    await db.platformVariant.update({
      where: { id: v.id },
      data: { status: "SUBMITTED", platformPostId: r.platformPostId, leaseUntil: null, nextAttemptAt: new Date(Date.now() + POLL_EVERY_MS), lastError: null, lastErrorClass: null },
    });
    s.submitted++;
    return;
  }

  const label = PLATFORMS[v.account.platform].label;
  if (r.errorClass === "AUTH") {
    await markNeedsReconnection(v.accountId, r.message);
    await db.platformVariant.update({ where: { id: v.id }, data: { status: "PAUSED", leaseUntil: null, lastError: r.message, lastErrorClass: "AUTH" } });
    s.paused++;
    return;
  }

  const policy = RETRY[r.errorClass];
  if (!final && v.attempts < policy.max) {
    await db.platformVariant.update({
      where: { id: v.id },
      data: { status: "AWAITING_RETRY", leaseUntil: null, lastError: r.message, lastErrorClass: r.errorClass, nextAttemptAt: new Date(Date.now() + backoffMs(r.errorClass, v.attempts, r.retryAfterSec)) },
    });
    s.retrying++;
    return;
  }

  await db.platformVariant.update({ where: { id: v.id }, data: { status: "FAILED", leaseUntil: null, lastError: r.message, lastErrorClass: r.errorClass } });
  await audit({ actorId: null, action: "variant.fail", brandId: v.post.brandId, targetType: "post", targetId: v.postId, metadata: { platform: v.account.platform, error: r.message } });
  await notifyUsers([v.post.createdById], { type: "post.failed", title: `"${v.post.title}" failed on ${label}`, body: r.message, link: `/posts/${v.postId}`, brandId: v.post.brandId });
  await completeIfDone(v.postId);
  s.failed++;
}

async function markPublished(v: LoadedVariant, platformPostId: string, permalink: string | null, warning?: string) {
  await db.platformVariant.update({
    where: { id: v.id },
    data: { status: "PUBLISHED", platformPostId, permalink, publishedAt: new Date(), leaseUntil: null, lastError: null, lastErrorClass: null },
  });
  await audit({ actorId: null, action: "variant.publish", brandId: v.post.brandId, targetType: "post", targetId: v.postId, metadata: { platform: v.account.platform, account: v.account.displayName } });
  await notifyUsers([v.post.createdById], {
    type: "post.published",
    title: `"${v.post.title}" is live on ${PLATFORMS[v.account.platform].label}`,
    body: v.account.isSimulated ? "Sandbox account — simulated, nothing was posted publicly." : warning,
    link: `/posts/${v.postId}`,
    brandId: v.post.brandId,
  });
  await completeIfDone(v.postId);
}

/** Token refresh failed or was revoked (ACC-05): pause everything queued for the account and tell the admins. */
export async function markNeedsReconnection(accountId: string, reason: string) {
  const account = await db.socialAccount.update({ where: { id: accountId }, data: { status: "NEEDS_RECONNECTION", lastError: reason } });
  await db.platformVariant.updateMany({
    where: { accountId, status: { in: ["SCHEDULED", "QUEUED", "AWAITING_RETRY"] } },
    data: { status: "PAUSED", lastError: "The account needs reconnecting before this can publish." },
  });
  await audit({ actorId: null, action: "account.expired", brandId: account.brandId, targetType: "account", targetId: accountId, metadata: { reason } });
  await notifyBrandAdmins(account.brandId, {
    type: "account.reconnect",
    title: `${PLATFORMS[account.platform].label} account "${account.displayName}" needs reconnecting`,
    body: `${reason} Scheduled posts for this account are paused.`,
    link: "/accounts",
  });
}

/** Once every variant is final, the post is complete (PRD §8.1). */
export async function completeIfDone(postId: string) {
  const variants = await db.platformVariant.findMany({ where: { postId }, select: { status: true } });
  if (variants.length && variants.every((v) => FINAL_STATES.includes(v.status))) {
    await db.post.updateMany({ where: { id: postId, status: "SCHEDULED" }, data: { status: "COMPLETED" } });
  }
}
