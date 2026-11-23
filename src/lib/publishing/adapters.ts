import type { ErrorClass, MediaAsset, Platform, PlatformVariant, Post, SocialAccount } from "@prisma/client";
import { PLATFORMS } from "../platforms";
import { db } from "../db";
import { PlatformError } from "../platform-api/http";
import { accessToken, canRefresh } from "../tokens";
import { facebook } from "./live/facebook";
import { instagram } from "./live/instagram";
import { linkedin } from "./live/linkedin";
import { youtube } from "./live/youtube";

// Every platform sits behind the same interface (PRD §6.2): the publisher
// never knows which API it's talking to.

export type PublishContext = {
  variant: PlatformVariant;
  post: Post;
  account: SocialAccount;
  media: MediaAsset[];
  thumbnail: MediaAsset | null;
  caption: string;
  title: string | null;
  description: string | null;
};

export type PublishResult =
  | { kind: "published"; platformPostId: string; permalink: string | null; warning?: string; raw?: unknown }
  | { kind: "submitted"; platformPostId: string; raw?: unknown }
  | { kind: "error"; errorClass: ErrorClass; message: string; retryAfterSec?: number; raw?: unknown };

/** What to look for on the platform after an unclear outcome. */
export type Trace = { since: Date; texts: string[] };
export type Existing = { platformPostId: string; permalink: string | null };
export type Profile = { displayName: string; handle: string | null; avatarUrl: string | null };

export interface PlatformAdapter {
  platform: Platform;
  /** The text a published post can be recognised by. */
  fingerprint(ctx: PublishContext): string;
  publish(ctx: PublishContext): Promise<PublishResult>;
  /** Poll a submitted upload (video, Reel) until it's live or errored (PUB-05). */
  getStatus(ctx: PublishContext): Promise<PublishResult>;
  /** After an ambiguous outcome, check whether the post already exists before posting again (PUB-08). Throws if it can't tell. */
  findExisting(ctx: PublishContext, trace: Trace): Promise<Existing | null>;
  /** Confirm the connection works and read the account's current name and picture (ACC-03). Throws if it doesn't. */
  verify(account: SocialAccount): Promise<Profile | null>;
}

/** A real platform: same shape, but handed a token and free to throw PlatformError. */
export interface LiveModule {
  fingerprint(ctx: PublishContext): string;
  publish(ctx: PublishContext, token: string): Promise<PublishResult>;
  getStatus(ctx: PublishContext, token: string): Promise<PublishResult>;
  findExisting(ctx: PublishContext, token: string, trace: Trace): Promise<Existing | null>;
  verify(account: SocialAccount, token: string): Promise<Profile>;
}

// ─── Simulated adapter ────────────────────────────────────────────────────
// Sandbox accounts publish here. Nothing leaves the building. Put one of these
// tags in a caption to rehearse the failure paths from the MVP acceptance
// criteria (PRD §18):
//   [sim:fail]   permanent validation failure
//   [sim:flaky]  transient failure on the first attempt, then success
//   [sim:auth]   token rejected → account needs reconnection
//   [sim:rate]   rate limited on the first attempt

function simId(ctx: PublishContext) {
  return `sim_${ctx.account.platform.toLowerCase()}_${ctx.variant.id.slice(-8)}`;
}

export const simulatedAdapter = (platform: Platform): PlatformAdapter => ({
  platform,
  fingerprint: (ctx) => ctx.caption,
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
  async verify() {
    return null;
  },
});

// ─── Live adapters ────────────────────────────────────────────────────────

const LIVE: Record<Platform, LiveModule> = { FACEBOOK: facebook, INSTAGRAM: instagram, LINKEDIN: linkedin, YOUTUBE: youtube };

/** Runs a call with a valid token. If the platform rejects the token, refresh once and try again (PRD §10.2). */
async function withToken<T>(account: SocialAccount, fn: (token: string) => Promise<T>): Promise<T> {
  try {
    return await fn(await accessToken(account));
  } catch (err) {
    if (err instanceof PlatformError && err.errorClass === "AUTH" && (await canRefresh(account.id))) return fn(await accessToken(account, true));
    throw err;
  }
}

async function result(work: Promise<PublishResult>): Promise<PublishResult> {
  try {
    return await work;
  } catch (err) {
    if (err instanceof PlatformError) return { kind: "error", errorClass: err.errorClass, message: err.message, retryAfterSec: err.retryAfterSec, raw: err.raw };
    throw err;
  }
}

const liveAdapter = (platform: Platform): PlatformAdapter => {
  const m = LIVE[platform];
  return {
    platform,
    fingerprint: m.fingerprint,
    publish: (ctx) => result(withToken(ctx.account, (t) => m.publish(ctx, t))),
    getStatus: (ctx) => result(withToken(ctx.account, (t) => m.getStatus(ctx, t))),
    findExisting: (ctx, trace) => withToken(ctx.account, (t) => m.findExisting(ctx, t, trace)),
    verify: (account) => withToken(account, (t) => m.verify(account, t)),
  };
};

export function adapterFor(account: SocialAccount): PlatformAdapter {
  return account.isSimulated ? simulatedAdapter(account.platform) : liveAdapter(account.platform);
}
