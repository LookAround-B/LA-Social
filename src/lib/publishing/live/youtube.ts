import type { MediaAsset } from "@prisma/client";
import { YOUTUBE_UPLOAD, googleError, youtubeGet } from "../../platform-api/google";
import { PlatformError, call, readJson, retryAfter, sameText } from "../../platform-api/http";
import { readBlob, readRange } from "../media-reader";
import type { LiveModule, PublishContext, PublishResult } from "../adapters";

// YouTube Data API v3 resumable uploads. A big upload can outlast one run, so
// the session is remembered as "session:<uri>" and the poller carries on from
// the last byte YouTube confirmed.

const SESSION = "session:";
const CHUNK = 16 * 1024 * 1024; // must be a multiple of 256 KB
const RUN_BUDGET_MS = 120_000;
const CATEGORY_PEOPLE_AND_BLOGS = "22"; // CON-07's category picker isn't built yet

const description = (ctx: PublishContext) => ctx.description ?? ctx.caption;

async function startSession(ctx: PublishContext, asset: MediaAsset, token: string): Promise<string> {
  const res = await call(`${YOUTUBE_UPLOAD}/videos?uploadType=resumable&part=snippet,status`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(asset.size),
      "X-Upload-Content-Type": asset.mime,
    },
    body: JSON.stringify({
      snippet: { title: ctx.title, description: description(ctx), tags: ctx.variant.tags, categoryId: CATEGORY_PEOPLE_AND_BLOGS },
      status: { privacyStatus: ctx.variant.visibility ?? "public", selfDeclaredMadeForKids: ctx.variant.madeForKids ?? false },
    }),
  });
  if (!res.ok) throw googleError(res.status, await readJson(res), retryAfter(res));
  const uri = res.headers.get("location");
  if (!uri) throw new PlatformError("UNKNOWN", "YouTube didn't open an upload session.");
  return uri;
}

/** Asks YouTube how much it has. */
async function progress(uri: string, size: number, token: string): Promise<{ done: Record<string, unknown> } | { next: number }> {
  const res = await call(uri, { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Range": `bytes */${size}` } });
  return interpret(res);
}

async function interpret(res: Response): Promise<{ done: Record<string, unknown> } | { next: number }> {
  if (res.status === 308) {
    const range = res.headers.get("range");
    return { next: range ? Number(range.split("-")[1]) + 1 : 0 };
  }
  const body = await readJson(res);
  if (res.ok) return { done: body };
  if (res.status === 404) throw new PlatformError("TRANSIENT", "YouTube's upload session expired before the upload finished.");
  throw googleError(res.status, body, retryAfter(res));
}

async function upload(uri: string, asset: MediaAsset, from: number, token: string): Promise<PublishResult> {
  const started = Date.now();
  let next = from;
  while (next < asset.size) {
    if (Date.now() - started > RUN_BUDGET_MS) return { kind: "submitted", platformPostId: SESSION + uri, raw: { uploaded: next, size: asset.size } };
    const end = Math.min(next + CHUNK, asset.size) - 1;
    const res = await call(uri, {
      method: "PUT",
      timeoutMs: 90_000,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": asset.mime, "Content-Range": `bytes ${next}-${end}/${asset.size}` },
      body: await readRange(asset, next, end),
    });
    const r = await interpret(res);
    if ("done" in r) return { kind: "submitted", platformPostId: String(r.done.id) };
    next = r.next;
  }
  const r = await progress(uri, asset.size, token);
  return "done" in r ? { kind: "submitted", platformPostId: String(r.done.id) } : { kind: "submitted", platformPostId: SESSION + uri };
}

const watchUrl = (ctx: PublishContext, id: string) => (ctx.variant.format === "SHORT" ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`);

/** Best effort: the video is already up, so a thumbnail problem is a warning, not a failure. */
async function setThumbnail(ctx: PublishContext, id: string, token: string): Promise<string | null> {
  if (!ctx.thumbnail) return null;
  try {
    const res = await call(`${YOUTUBE_UPLOAD}/thumbnails/set?videoId=${encodeURIComponent(id)}`, {
      method: "POST",
      timeoutMs: 60_000,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": ctx.thumbnail.mime },
      body: await readBlob(ctx.thumbnail),
    });
    if (res.ok) return null;
    return `The custom thumbnail wasn't accepted: ${googleError(res.status, await readJson(res)).message}`;
  } catch {
    return "The custom thumbnail couldn't be uploaded.";
  }
}

export const youtube: LiveModule = {
  fingerprint: (ctx) => ctx.title ?? "",

  async publish(ctx, token) {
    const asset = ctx.media[0];
    if (!asset) throw new PlatformError("VALIDATION", "YouTube needs a video.");
    const uri = await startSession(ctx, asset, token);
    return upload(uri, asset, 0, token);
  },

  async getStatus(ctx, token) {
    const ref = ctx.variant.platformPostId ?? "";
    if (ref.startsWith(SESSION)) {
      const uri = ref.slice(SESSION.length);
      const p = await progress(uri, ctx.media[0].size, token);
      return "done" in p ? { kind: "submitted", platformPostId: String(p.done.id) } : upload(uri, ctx.media[0], p.next, token);
    }
    const item = ((await youtubeGet("videos", { part: "status", id: ref }, token)).items as { status: { uploadStatus: string; failureReason?: string; rejectionReason?: string; privacyStatus: string } }[] | undefined)?.[0];
    if (!item) throw new PlatformError("VALIDATION", "YouTube no longer has this video — it may have been removed.");
    const { uploadStatus, failureReason, rejectionReason, privacyStatus } = item.status;
    if (["failed", "rejected", "deleted"].includes(uploadStatus)) {
      throw new PlatformError("VALIDATION", `YouTube ${uploadStatus} the video${failureReason || rejectionReason ? ` (${failureReason ?? rejectionReason})` : ""}.`, undefined, item.status);
    }
    if (uploadStatus !== "processed") return { kind: "submitted", platformPostId: ref, raw: item.status };
    const wanted = ctx.variant.visibility ?? "public";
    const warnings = [
      privacyStatus !== wanted ? `YouTube made this video ${privacyStatus} instead of ${wanted}.` : null,
      await setThumbnail(ctx, ref, token),
    ].filter(Boolean);
    return { kind: "published", platformPostId: ref, permalink: watchUrl(ctx, ref), warning: warnings.join(" ") || undefined };
  },

  async findExisting(ctx, token, { since, texts }) {
    type Channel = { contentDetails: { relatedPlaylists: { uploads: string } } };
    const channel = ((await youtubeGet("channels", { part: "contentDetails", id: ctx.account.externalId }, token)).items as Channel[] | undefined)?.[0];
    if (!channel) throw new PlatformError("AUTH", "YouTube no longer gives access to this channel.");
    type Item = { snippet: { title: string; publishedAt: string; resourceId: { videoId: string } } };
    const items = ((await youtubeGet("playlistItems", { part: "snippet", playlistId: channel.contentDetails.relatedPlaylists.uploads, maxResults: "25" }, token)).items ?? []) as Item[];
    const hit = items.find((i) => new Date(i.snippet.publishedAt) >= since && texts.some((t) => sameText(t, i.snippet.title)));
    if (!hit) return null;
    const id = hit.snippet.resourceId.videoId;
    const status = ((await youtubeGet("videos", { part: "status", id }, token)).items as { status: { uploadStatus: string } }[] | undefined)?.[0]?.status.uploadStatus;
    return status && !["failed", "rejected", "deleted"].includes(status) ? { platformPostId: id, permalink: watchUrl(ctx, id) } : null;
  },

  async verify(account, token) {
    type Channel = { snippet: { title: string; customUrl?: string; thumbnails?: { default?: { url: string } } } };
    const c = ((await youtubeGet("channels", { part: "snippet", id: account.externalId }, token)).items as Channel[] | undefined)?.[0];
    if (!c) throw new PlatformError("AUTH", "YouTube no longer gives access to this channel.");
    return { displayName: c.snippet.title, handle: c.snippet.customUrl ?? null, avatarUrl: c.snippet.thumbnails?.default?.url ?? null };
  },
};
