import type { ErrorClass, MediaAsset, Platform, PlatformVariant, Post, SocialAccount } from "@prisma/client";
import { PLATFORMS } from "../platforms";
import { db } from "../db";

// Every platform sits behind the same interface (PRD §6.2): the publisher
// never knows which API it's talking to.

export type PublishContext = {
  variant: PlatformVariant;
  post: Post;
  account: SocialAccount;
  media: MediaAsset[];
  caption: string;
  title: string | null;
  description: string | null;
};

export type PublishResult =
  | { kind: "published"; platformPostId: string; permalink: string | null; raw?: unknown }
  | { kind: "submitted"; platformPostId: string; raw?: unknown }
  | { kind: "error"; errorClass: ErrorClass; message: string; retryAfterSec?: number; raw?: unknown };

export interface PlatformAdapter {
  platform: Platform;
  publish(ctx: PublishContext): Promise<PublishResult>;
  /** Poll a submitted upload (video, Reel) until it's live or errored (PUB-05). */
  getStatus(ctx: PublishContext): Promise<PublishResult>;
  /** After an ambiguous outcome, check whether the post already exists before posting again (PUB-08). */
  findExisting(ctx: PublishContext): Promise<{ platformPostId: string; permalink: string | null } | null>;
}

// ─── Simulated adapter ────────────────────────────────────────────────────
// Sandbox accounts publish here until the real platform apps are approved.
// Nothing leaves the building. Put one of these tags in a caption to rehearse
// the failure paths from the MVP acceptance criteria (PRD §18):
//   [sim:fail]   permanent validation failure
//   [sim:flaky]  transient failure on the first attempt, then success
//   [sim:auth]   token rejected → account needs reconnection
//   [sim:rate]   rate limited on the first attempt

function simId(ctx: PublishContext) {
  return `sim_${ctx.account.platform.toLowerCase()}_${ctx.variant.id.slice(-8)}`;
}

export const simulatedAdapter = (platform: Platform): PlatformAdapter => ({
  platform,
  async publish(ctx) {
    const text = `${ctx.caption} ${ctx.description ?? ""}`;
    const attempt = ctx.variant.attempts; // already incremented by the claim
    if (text.includes("[sim:fail]")) {
      return { kind: "error", errorClass: "VALIDATION", message: `${PLATFORMS[platform].label} rejected the post: media format not supported (simulated).` };
    }
    if (text.includes("[sim:auth]")) {
      return { kind: "error", errorClass: "AUTH", message: "The access token was revoked by the user (simulated)." };
    }
    if (text.includes("[sim:flaky]") && attempt <= 1) {
      return { kind: "error", errorClass: "TRANSIENT", message: "Platform returned 503 Service Unavailable (simulated)." };
    }
    if (text.includes("[sim:rate]") && attempt <= 1) {
      return { kind: "error", errorClass: "RATE_LIMITED", message: "Rate limit reached (simulated).", retryAfterSec: 60 };
    }
    const id = simId(ctx);
    // Video goes through an asynchronous processing step on every real platform.
    if (ctx.media.some((m) => m.kind === "VIDEO")) return { kind: "submitted", platformPostId: id };
    return { kind: "published", platformPostId: id, permalink: null };
  },
  async getStatus(ctx) {
    return { kind: "published", platformPostId: ctx.variant.platformPostId ?? simId(ctx), permalink: null };
  },
  async findExisting(ctx) {
    // The "platform" here is our own publish log: a previous attempt that got
    // through means the post exists.
    const hit = await db.publishLog.findFirst({ where: { variantId: ctx.variant.id, outcome: { in: ["published", "submitted"] } } });
    return hit ? { platformPostId: simId(ctx), permalink: null } : null;
  },
});

// ─── Live adapters ────────────────────────────────────────────────────────
// Placeholders until Phase 3. Each one becomes a module that calls the
// official API only (Instagram Graph content publishing, Pages API, LinkedIn
// Posts API, YouTube Data API v3) — see docs/LookAround-Social-External-Requirements.pdf.

const notConnected = (platform: Platform): PlatformAdapter => ({
  platform,
  async publish() {
    return {
      kind: "error",
      errorClass: "VALIDATION",
      message: `Live publishing to ${PLATFORMS[platform].label} isn't switched on yet — it's waiting on platform API approval (Phase 0/3).`,
    };
  },
  async getStatus(ctx) {
    return this.publish(ctx);
  },
  async findExisting() {
    return null;
  },
});

export function adapterFor(account: SocialAccount): PlatformAdapter {
  if (account.isSimulated) return simulatedAdapter(account.platform);
  return notConnected(account.platform);
}
