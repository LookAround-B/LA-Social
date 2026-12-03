import type { MediaAsset } from "@prisma/client";
import { linkedin as api, linkedinPut, organisations } from "../../platform-api/linkedin";
import { PlatformError, sameText } from "../../platform-api/http";
import { readBlob, readRange } from "../media-reader";
import type { LiveModule, PublishContext, PublishResult } from "../adapters";

// LinkedIn company pages. A video is remembered as "video:<urn>" until
// LinkedIn has processed it; only then is the post created.

const VIDEO = "video:";

const RESERVED = /[\\|{}@[\]()<>#*_~]/g;
const escape = (s: string) => s.replace(RESERVED, "\\$&");

/** LinkedIn's "little text": reserved characters escaped, #tags turned into real hashtags. */
export function littleText(text: string): string {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(/(?<![\p{L}\p{N}_&/])#([\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)/gu)) {
    out += escape(text.slice(last, m.index)) + `{hashtag|\\#|${escape(m[1])}}`;
    last = m.index + m[0].length;
  }
  return out + escape(text.slice(last));
}

/** The reverse, for comparing what LinkedIn has with what we sent. */
export function plainText(little: string): string {
  return little.replace(/\{hashtag\|\\?[#＃]\|((?:\\.|[^}\\])*)\}/gu, "#$1").replace(/\\([\\|{}@[\]()<>#*_~])/g, "$1");
}

const owner = (ctx: PublishContext) => `urn:li:organization:${ctx.account.externalId}`;

async function uploadImage(ctx: PublishContext, asset: MediaAsset, token: string): Promise<string> {
  const { body } = await api("images?action=initializeUpload", token, { method: "POST", json: { initializeUploadRequest: { owner: owner(ctx) } } });
  const v = body.value as { uploadUrl: string; image: string };
  await linkedinPut(v.uploadUrl, await readBlob(asset), token);
  return v.image;
}

async function uploadVideo(ctx: PublishContext, asset: MediaAsset, token: string): Promise<string> {
  const { body } = await api("videos?action=initializeUpload", token, {
    method: "POST",
    json: { initializeUploadRequest: { owner: owner(ctx), fileSizeBytes: asset.size, uploadCaptions: false, uploadThumbnail: false } },
  });
  const v = body.value as { video: string; uploadToken: string; uploadInstructions: { firstByte: number; lastByte: number; uploadUrl: string }[] };
  const parts: string[] = [];
  for (const i of v.uploadInstructions) {
    const etag = await linkedinPut(i.uploadUrl, await readRange(asset, i.firstByte, i.lastByte), null);
    if (!etag) throw new PlatformError("TRANSIENT", "LinkedIn didn't confirm part of the video upload.");
    parts.push(etag);
  }
  await api("videos?action=finalizeUpload", token, { method: "POST", json: { finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken ?? "", uploadedPartIds: parts } } });
  return v.video;
}

async function createPost(ctx: PublishContext, token: string, content?: Record<string, unknown>): Promise<PublishResult> {
  const { headers } = await api("posts", token, {
    method: "POST",
    json: {
      author: owner(ctx),
      commentary: littleText(ctx.caption),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
      ...(content ? { content } : {}),
    },
  });
  const id = headers.get("x-restli-id") ?? "";
  return { kind: "published", platformPostId: id, permalink: id ? link(id) : null };
}

const link = (urn: string) => `https://www.linkedin.com/feed/update/${urn}/`;

/** LinkedIn requires a title on link posts. The working title is internal, so use the caption's first line. */
function articleTitle(ctx: PublishContext): string {
  const line = ctx.caption.split("\n").find((l) => l.trim())?.trim();
  return (ctx.title?.trim() || line || new URL(ctx.post.linkUrl!).hostname).slice(0, 200);
}

export const linkedin: LiveModule = {
  fingerprint: (ctx) => ctx.caption,

  async publish(ctx, token) {
    switch (ctx.variant.format) {
      case "TEXT":
        return createPost(ctx, token);
      case "ARTICLE":
        return createPost(ctx, token, { article: { source: ctx.post.linkUrl, title: articleTitle(ctx) } });
      case "IMAGE":
        return createPost(ctx, token, { media: { id: await uploadImage(ctx, ctx.media[0], token) } });
      case "MULTI_IMAGE": {
        const images: { id: string }[] = [];
        for (const asset of ctx.media) images.push({ id: await uploadImage(ctx, asset, token) });
        return createPost(ctx, token, { multiImage: { images } });
      }
      case "VIDEO":
        return { kind: "submitted", platformPostId: VIDEO + (await uploadVideo(ctx, ctx.media[0], token)) };
      default:
        throw new PlatformError("VALIDATION", `LinkedIn can't publish ${ctx.variant.format.toLowerCase()} posts.`);
    }
  },

  async getStatus(ctx, token) {
    const ref = ctx.variant.platformPostId ?? "";
    if (!ref.startsWith(VIDEO)) return { kind: "published", platformPostId: ref, permalink: ref ? link(ref) : null };
    const urn = ref.slice(VIDEO.length);
    const { body } = await api(`videos/${encodeURIComponent(urn)}`, token);
    if (body.status === "AVAILABLE") return createPost(ctx, token, { media: { id: urn, ...(ctx.title ? { title: ctx.title } : {}) } });
    if (body.status === "PROCESSING_FAILED") throw new PlatformError("VALIDATION", `LinkedIn couldn't process the video${body.processingFailureReason ? `: ${body.processingFailureReason}` : "."}`, undefined, { status: body.status });
    return { kind: "submitted", platformPostId: ref, raw: { status: body.status } };
  },

  async findExisting(ctx, token, { since, texts }) {
    const { body } = await api(`posts?q=author&author=${encodeURIComponent(owner(ctx))}&count=25&sortBy=CREATED`, token, { headers: { "X-RestLi-Method": "FINDER" } });
    const rows = (body.elements ?? []) as { id: string; commentary?: string; createdAt?: number; publishedAt?: number }[];
    const hit = rows.find((r) => (r.publishedAt ?? r.createdAt ?? 0) >= since.getTime() && texts.some((t) => sameText(t, plainText(r.commentary ?? ""))));
    return hit ? { platformPostId: hit.id, permalink: link(hit.id) } : null;
  },

  async verify(account, token) {
    const org = (await organisations([account.externalId], token)).get(account.externalId);
    if (!org) throw new PlatformError("AUTH", "LinkedIn no longer gives access to this page.");
    return { displayName: org.name, handle: org.handle, avatarUrl: null };
  },
};
