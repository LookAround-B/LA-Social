import { GRAPH, GRAPH_VIDEO, metaGet, metaPost, metaUpload } from "../../platform-api/meta";
import { PlatformError, sameText } from "../../platform-api/http";
import { publicUrl, readBlob } from "../media-reader";
import type { LiveModule, PublishContext, PublishResult } from "../adapters";

// Facebook Pages through the Graph API, with a Page access token.

async function photo(ctx: PublishContext, index: number, params: Record<string, string | boolean>, token: string) {
  const asset = ctx.media[index];
  const url = publicUrl(asset);
  const path = `${ctx.account.externalId}/photos`;
  if (url) return metaPost(path, { ...params, url }, token, { timeoutMs: 60_000 });
  return metaPost(path, params, token, { file: { field: "source", blob: await readBlob(asset), name: asset.name }, timeoutMs: 120_000 });
}

/** The post is already live by now, so failing to read its link must not look like a failed publish. */
async function permalink(id: string, token: string): Promise<string | null> {
  try {
    const url = (await metaGet(id, { fields: "permalink_url" }, token)).permalink_url;
    if (!url) return null;
    return String(url).startsWith("/") ? `https://www.facebook.com${url}` : String(url);
  } catch {
    return null;
  }
}

async function published(id: string, token: string): Promise<PublishResult> {
  return { kind: "published", platformPostId: id, permalink: await permalink(id, token) };
}

export const facebook: LiveModule = {
  fingerprint: (ctx) => ctx.caption,

  async publish(ctx, token) {
    const page = ctx.account.externalId;
    switch (ctx.variant.format) {
      case "TEXT":
        return published(String((await metaPost(`${page}/feed`, { message: ctx.caption }, token)).id), token);
      case "LINK":
        return published(String((await metaPost(`${page}/feed`, { message: ctx.caption, link: ctx.post.linkUrl ?? undefined }, token)).id), token);
      case "PHOTO": {
        const r = await photo(ctx, 0, { caption: ctx.caption, published: true }, token);
        return published(String(r.post_id ?? r.id), token);
      }
      case "MULTI_PHOTO": {
        const attached: Record<string, string> = {};
        for (let i = 0; i < ctx.media.length; i++) {
          const r = await photo(ctx, i, { published: false }, token);
          attached[`attached_media[${i}]`] = JSON.stringify({ media_fbid: String(r.id) });
        }
        return published(String((await metaPost(`${page}/feed`, { message: ctx.caption, ...attached }, token)).id), token);
      }
      case "VIDEO": {
        const asset = ctx.media[0];
        const url = publicUrl(asset);
        const params = { description: ctx.caption, title: ctx.title ?? undefined };
        const r = url
          ? await metaPost(`${page}/videos`, { ...params, file_url: url }, token, { base: GRAPH_VIDEO, timeoutMs: 120_000 })
          : await metaPost(`${page}/videos`, params, token, { base: GRAPH_VIDEO, file: { field: "source", blob: await readBlob(asset), name: asset.name }, timeoutMs: 200_000 });
        return { kind: "submitted", platformPostId: String(r.id) };
      }
      case "REEL": {
        const start = await metaPost(`${page}/video_reels`, { upload_phase: "start" }, token);
        const id = String(start.video_id);
        const asset = ctx.media[0];
        const url = publicUrl(asset);
        await metaUpload(String(start.upload_url ?? `${GRAPH.replace("graph.", "rupload.")}/video-upload/${id}`), token, url ? { fileUrl: url } : { blob: await readBlob(asset) });
        await metaPost(`${page}/video_reels`, { video_id: id, upload_phase: "finish", video_state: "PUBLISHED", description: ctx.caption, title: ctx.title ?? undefined }, token);
        return { kind: "submitted", platformPostId: id };
      }
      default:
        throw new PlatformError("VALIDATION", `Facebook can't publish ${ctx.variant.format.toLowerCase()} posts.`);
    }
  },

  async getStatus(ctx, token) {
    const id = ctx.variant.platformPostId!;
    const status = ((await metaGet(id, { fields: "status" }, token)).status ?? {}) as {
      video_status?: string;
      processing_phase?: { errors?: { message?: string }[]; error?: { message?: string } };
    };
    if (status.video_status === "ready") return published(id, token);
    if (["error", "expired", "upload_failed"].includes(status.video_status ?? "")) {
      const why = status.processing_phase?.error?.message ?? status.processing_phase?.errors?.[0]?.message;
      throw new PlatformError("VALIDATION", `Facebook couldn't process the video${why ? `: ${why}` : "."}`, undefined, status);
    }
    return { kind: "submitted", platformPostId: id, raw: status };
  },

  async findExisting(ctx, token, { since, texts }) {
    const rows = ((await metaGet(`${ctx.account.externalId}/published_posts`, { fields: "id,message,created_time,permalink_url", limit: 25 }, token)).data ?? []) as {
      id: string;
      message?: string;
      created_time: string;
      permalink_url?: string;
    }[];
    const hit = rows.find((r) => new Date(r.created_time) >= since && texts.some((t) => sameText(t, r.message)));
    return hit ? { platformPostId: hit.id, permalink: hit.permalink_url ?? null } : null;
  },

  async verify(account, token) {
    const p = await metaGet(account.externalId, { fields: "name,username,picture{url}" }, token);
    return { displayName: String(p.name), handle: p.username ? String(p.username) : null, avatarUrl: (p.picture as { data?: { url?: string } } | undefined)?.data?.url ?? null };
  },
};
