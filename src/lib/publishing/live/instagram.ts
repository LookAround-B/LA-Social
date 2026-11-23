import { GRAPH, metaGet, metaPost, metaUpload } from "../../platform-api/meta";
import { PlatformError, sameText } from "../../platform-api/http";
import { publicUrl, readBlob } from "../media-reader";
import type { LiveModule, PublishContext, PublishResult } from "../adapters";

// Instagram content publishing (Facebook Login path): create a media
// container, wait until Instagram has ingested it, then publish the container.
// A container is remembered as "container:<id>" until it goes live.

const CONTAINER = "container:";
const WAIT = { tries: 8, everyMs: 3_000 };

function imageUrl(ctx: PublishContext, index: number): string {
  const asset = ctx.media[index];
  const url = publicUrl(asset);
  if (!url) throw new PlatformError("VALIDATION", "Instagram fetches images from a public address, so this needs cloud storage (Vercel Blob). Files saved on a developer machine can't be used.");
  if (asset.mime !== "image/jpeg") throw new PlatformError("VALIDATION", `Instagram only accepts JPEG images — ${asset.name} is ${asset.mime}.`);
  return url;
}

async function containerStatus(id: string, token: string): Promise<{ code: string; detail: string }> {
  const r = await metaGet(id, { fields: "status_code,status" }, token);
  return { code: String(r.status_code ?? ""), detail: String(r.status ?? "") };
}

async function ready(id: string, token: string, wait: (ms: number) => Promise<void>): Promise<boolean> {
  for (let i = 0; i < WAIT.tries; i++) {
    const s = await containerStatus(id, token);
    if (s.code === "FINISHED") return true;
    if (s.code === "ERROR" || s.code === "EXPIRED") throw new PlatformError("VALIDATION", `Instagram couldn't use the media. ${s.detail}`.trim(), undefined, s);
    await wait(WAIT.everyMs);
  }
  return false;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function publishContainer(ctx: PublishContext, id: string, token: string): Promise<PublishResult> {
  const r = await metaPost(`${ctx.account.externalId}/media_publish`, { creation_id: id }, token, { timeoutMs: 60_000 });
  const mediaId = String(r.id);
  // Live now: failing to read the link must not look like a failed publish.
  let permalink: string | null = null;
  try {
    permalink = String((await metaGet(mediaId, { fields: "permalink" }, token)).permalink ?? "") || null;
  } catch {}
  return { kind: "published", platformPostId: mediaId, permalink };
}

export const instagram: LiveModule = {
  fingerprint: (ctx) => ctx.caption,

  async publish(ctx, token) {
    const media = `${ctx.account.externalId}/media`;
    let id: string;
    switch (ctx.variant.format) {
      case "FEED":
        id = String((await metaPost(media, { image_url: imageUrl(ctx, 0), caption: ctx.caption }, token, { timeoutMs: 60_000 })).id);
        break;
      case "CAROUSEL": {
        const urls = ctx.media.map((_, i) => imageUrl(ctx, i));
        const children: string[] = [];
        for (const image_url of urls) children.push(String((await metaPost(media, { image_url, is_carousel_item: true }, token, { timeoutMs: 60_000 })).id));
        for (const child of children) {
          if (!(await ready(child, token, sleep))) throw new PlatformError("TRANSIENT", "Instagram is still processing the carousel images.");
        }
        id = String((await metaPost(media, { media_type: "CAROUSEL", children: children.join(","), caption: ctx.caption }, token)).id);
        break;
      }
      case "REEL": {
        const asset = ctx.media[0];
        const url = publicUrl(asset);
        if (url) {
          id = String((await metaPost(media, { media_type: "REELS", video_url: url, caption: ctx.caption, share_to_feed: true }, token, { timeoutMs: 60_000 })).id);
        } else {
          const r = await metaPost(media, { media_type: "REELS", upload_type: "resumable", caption: ctx.caption, share_to_feed: true }, token);
          id = String(r.id);
          await metaUpload(String(r.uri ?? `${GRAPH.replace("graph.facebook.com", "rupload.facebook.com/ig-api-upload")}/${id}`), token, { blob: await readBlob(asset) });
        }
        // Video takes minutes to ingest; the poller publishes it.
        return { kind: "submitted", platformPostId: CONTAINER + id };
      }
      default:
        throw new PlatformError("VALIDATION", `Instagram can't publish ${ctx.variant.format.toLowerCase()} posts.`);
    }
    if (await ready(id, token, sleep)) return publishContainer(ctx, id, token);
    return { kind: "submitted", platformPostId: CONTAINER + id };
  },

  async getStatus(ctx, token) {
    const ref = ctx.variant.platformPostId ?? "";
    if (!ref.startsWith(CONTAINER)) return { kind: "published", platformPostId: ref, permalink: null };
    const id = ref.slice(CONTAINER.length);
    const s = await containerStatus(id, token);
    switch (s.code) {
      case "FINISHED":
        return publishContainer(ctx, id, token);
      case "PUBLISHED": {
        // An earlier run published it but didn't get to record that.
        const hit = await instagram.findExisting(ctx, token, { since: ctx.variant.createdAt, texts: [ctx.caption] });
        return { kind: "published", platformPostId: hit?.platformPostId ?? id, permalink: hit?.permalink ?? null };
      }
      case "ERROR":
      case "EXPIRED":
        throw new PlatformError("VALIDATION", `Instagram couldn't use the media. ${s.detail}`.trim(), undefined, s);
      default:
        return { kind: "submitted", platformPostId: ref, raw: s };
    }
  },

  async findExisting(ctx, token, { since, texts }) {
    const rows = ((await metaGet(`${ctx.account.externalId}/media`, { fields: "id,caption,timestamp,permalink", limit: 25 }, token)).data ?? []) as {
      id: string;
      caption?: string;
      timestamp: string;
      permalink?: string;
    }[];
    const hit = rows.find((r) => new Date(r.timestamp) >= since && texts.some((t) => sameText(t, r.caption)));
    return hit ? { platformPostId: hit.id, permalink: hit.permalink ?? null } : null;
  },

  async verify(account, token) {
    const p = await metaGet(account.externalId, { fields: "username,name,profile_picture_url" }, token);
    return { displayName: String(p.name || p.username), handle: p.username ? `@${p.username}` : null, avatarUrl: p.profile_picture_url ? String(p.profile_picture_url) : null };
  },
};
