import type { ContentType, Platform } from "@prisma/client";
import { PLATFORMS, findFormat } from "./platforms";

// Pure validation shared by the editor (instant, client-side) and the server
// (authoritative, before anything is scheduled) — CON-03, MED-08.

export type MediaInfo = {
  id: string;
  kind: "IMAGE" | "VIDEO" | "PDF" | "OTHER";
  width?: number | null;
  height?: number | null;
  durationSec?: number | null;
  name: string;
  mime?: string;
  size?: number;
  url?: string;
};

export type VariantInput = {
  platform: Platform;
  format: string;
  caption: string;
  title?: string | null;
  description?: string | null;
  tags?: string[];
  madeForKids?: boolean | null;
  /** Sandbox account: real-platform file rules become a heads-up instead of blocking. */
  simulated?: boolean;
};

export type Issue = { level: "error" | "warning"; field: string; message: string };

const HASHTAG = /(^|\s)#[\p{L}\p{N}_]+/gu;

export function countHashtags(text: string): number {
  return text.match(HASHTAG)?.length ?? 0;
}

export function validateVariant(
  v: VariantInput,
  ctx: { contentType: ContentType; media: MediaInfo[]; linkUrl?: string | null },
): Issue[] {
  const p = PLATFORMS[v.platform];
  const issues: Issue[] = [];
  const format = findFormat(v.platform, ctx.contentType, v.format);

  if (!format) {
    issues.push({ level: "error", field: "format", message: `${p.label} can't publish this content type.` });
    return issues;
  }

  // Caption / description
  const text = p.youtubeFields ? (v.description ?? v.caption) : v.caption;
  if (text.length > p.captionMax) {
    issues.push({ level: "error", field: "caption", message: `${p.youtubeFields ? "Description" : "Caption"} is ${text.length - p.captionMax} characters over the ${p.captionMax.toLocaleString("en-IN")} limit.` });
  }
  if (p.hashtagMax && countHashtags(text) > p.hashtagMax) {
    issues.push({ level: "error", field: "caption", message: `${p.label} allows at most ${p.hashtagMax} hashtags (found ${countHashtags(text)}).` });
  }
  if (!p.linksClickable && /https?:\/\//i.test(text)) {
    issues.push({ level: "warning", field: "caption", message: `Links aren't clickable in ${p.label} captions.` });
  }
  if (format.media === "none" && ctx.contentType === "TEXT" && !text.trim()) {
    issues.push({ level: "error", field: "caption", message: "A text post needs a caption." });
  }
  if (ctx.contentType === "LINK" && !ctx.linkUrl) {
    issues.push({ level: "error", field: "link", message: "Add the link to share." });
  }

  // YouTube specifics (CON-07)
  if (p.youtubeFields) {
    const title = (v.title ?? "").trim();
    if (!title) issues.push({ level: "error", field: "title", message: "YouTube needs a title." });
    else if (/[<>]/.test(title) || /[<>]/.test(text)) issues.push({ level: "error", field: "title", message: "YouTube doesn't allow < or > in titles and descriptions." });
    else if (p.titleMax && title.length > p.titleMax) issues.push({ level: "error", field: "title", message: `Title is ${title.length - p.titleMax} characters over the ${p.titleMax} limit.` });
    if (v.madeForKids == null) issues.push({ level: "error", field: "madeForKids", message: "Say whether this video is made for kids (YouTube requires it)." });
    const tagChars = (v.tags ?? []).join(",").length;
    if (p.tagsMaxChars && tagChars > p.tagsMaxChars) issues.push({ level: "error", field: "tags", message: `Tags use ${tagChars} of ${p.tagsMaxChars} allowed characters.` });
  }

  // Media
  const media = ctx.media;
  if (format.media === "none") {
    if (media.length > 0 && ctx.contentType !== "LINK") issues.push({ level: "warning", field: "media", message: "Attached media will be ignored for this format." });
    return issues;
  }
  const wantKind = format.media === "video" ? "VIDEO" : "IMAGE";
  const wrong = media.filter((m) => m.kind !== wantKind);
  if (wrong.length) issues.push({ level: "error", field: "media", message: `${format.label} needs ${wantKind === "VIDEO" ? "a video" : "images"} — remove ${wrong.map((m) => m.name).join(", ")}.` });
  if (format.minItems && media.length < format.minItems) issues.push({ level: "error", field: "media", message: format.minItems === 1 ? `Add ${wantKind === "VIDEO" ? "a video" : "an image"}.` : `Add at least ${format.minItems} images.` });
  if (format.maxItems && media.length > format.maxItems) issues.push({ level: "error", field: "media", message: `${p.label} ${format.label.toLowerCase()} allows at most ${format.maxItems} item${format.maxItems === 1 ? "" : "s"}.` });

  const fileRule: Issue["level"] = v.simulated ? "warning" : "error";
  for (const m of media) {
    if (format.mimes && m.mime && m.kind === wantKind && !format.mimes.includes(m.mime)) {
      const names = format.mimes.map((x) => x.split("/")[1].replace("quicktime", "mov").toUpperCase()).join(", ");
      issues.push({ level: fileRule, field: "media", message: `${p.label} ${format.label.toLowerCase()} accepts ${names} — ${m.name} is ${m.mime.split("/")[1].toUpperCase()}.` });
    }
    if (format.maxBytes && m.size && m.size > format.maxBytes) {
      issues.push({ level: fileRule, field: "media", message: `${m.name} is ${Math.ceil(m.size / 1048576)} MB; ${p.label} ${format.label.toLowerCase()} allows up to ${format.maxBytes / 1048576} MB.` });
    }
    if (format.publicMedia && m.url && !m.url.startsWith("https://")) {
      issues.push({ level: fileRule, field: "media", message: `${p.label} fetches images from a public address, so ${m.name} needs cloud storage (Vercel Blob) before it can go out.` });
    }
    if (format.aspect && m.width && m.height) {
      const r = m.width / m.height;
      if (r < format.aspect.min - 0.01 || r > format.aspect.max + 0.01) {
        issues.push({ level: "error", field: "media", message: `${m.name} is ${m.width}×${m.height}; ${p.label} ${format.label} needs ${format.aspect.label}.` });
      }
    }
    if (format.durationSec && m.durationSec != null) {
      if (m.durationSec < format.durationSec.min) issues.push({ level: "error", field: "media", message: `${m.name} is ${Math.round(m.durationSec)}s; minimum is ${format.durationSec.min}s.` });
      if (m.durationSec > format.durationSec.max) issues.push({ level: "error", field: "media", message: `${m.name} is ${fmtDuration(m.durationSec)}; ${p.label} ${format.label} allows up to ${fmtDuration(format.durationSec.max)}.` });
    }
    if (m.kind === "VIDEO" && m.durationSec == null) issues.push({ level: "warning", field: "media", message: `Couldn't read the length of ${m.name}; it will be checked again at publish time.` });
  }
  return issues;
}

function fmtDuration(sec: number) {
  const s = Math.round(sec);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m${s % 60 ? ` ${s % 60}s` : ""}`;
}
