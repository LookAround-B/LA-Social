"use client";

import { Globe2, Heart, MessageCircle, Play, Send, ThumbsUp } from "lucide-react";
import type { Platform } from "@prisma/client";
import type { LibraryAsset } from "@/actions/media";
import { PlatformIcon } from "@/components/ui";

/** A rough, platform-flavoured preview (CON-05) — layout, not pixel-perfect. */
export function Preview({
  platform,
  format,
  name,
  handle,
  caption,
  title,
  media,
  thumbnail,
  linkUrl,
}: {
  platform: Platform;
  format: string;
  name: string;
  handle: string | null;
  caption: string;
  title: string | null;
  media: LibraryAsset[];
  thumbnail: LibraryAsset | null;
  linkUrl: string;
}) {
  const first = media[0];
  const vertical = format === "REEL" || format === "SHORT";
  const head = (
    <div className="flex items-center gap-2.5 px-3.5 py-3">
      <PlatformIcon platform={platform} size={30} />
      <div className="min-w-0 leading-tight">
        <div className="truncate text-[12.5px] font-semibold">{platform === "INSTAGRAM" ? (handle ?? name).replace(/^@/, "") : name}</div>
        <div className="flex items-center gap-1 text-[10.5px] text-muted">
          {platform === "LINKEDIN" ? "Company page · now" : "Just now"} {platform === "FACEBOOK" && <Globe2 size={10} />}
        </div>
      </div>
    </div>
  );

  const visual = first ? (
    <div className="relative mx-auto overflow-hidden bg-[#0A0E1C]" style={{ aspectRatio: vertical ? "9 / 14" : platform === "YOUTUBE" ? "16 / 9" : first.width && first.height ? `${first.width} / ${first.height}` : "4 / 5", maxHeight: 420 }}>
      {first.kind === "IMAGE" ? (
        // eslint-disable-next-line @next/next/no-img-element -- preview of user media
        <img src={first.url} alt="" className="h-full w-full object-cover" />
      ) : (
        <>
          {platform === "YOUTUBE" && thumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element -- preview of user media
            <img src={thumbnail.url} alt="" className="h-full w-full object-cover" />
          ) : (
            <video src={first.url} muted preload="metadata" className="h-full w-full object-cover" />
          )}
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white">
              <Play size={20} fill="white" />
            </span>
          </span>
        </>
      )}
      {media.length > 1 && <span className="absolute right-2.5 top-2.5 rounded-full bg-black/60 px-2 py-0.5 text-[10.5px] font-semibold text-white">1/{media.length}</span>}
    </div>
  ) : linkUrl ? (
    <div className="mx-3.5 mb-3 overflow-hidden rounded-xl border border-line">
      <div className="h-24 bg-gradient-to-br from-[#DBEAFE] to-[#EFF6FF] dark:from-[#1e3a8a]/40 dark:to-transparent" />
      <div className="px-3 py-2 text-[11px] text-muted">{safeHost(linkUrl)}</div>
    </div>
  ) : null;

  const text = (limit: number) => (
    <p className="whitespace-pre-wrap break-words px-3.5 text-[12.5px] leading-relaxed">
      {caption.length > limit ? (
        <>
          {caption.slice(0, limit)}… <span className="text-muted">more</span>
        </>
      ) : (
        caption || <span className="text-muted">Your caption will appear here.</span>
      )}
    </p>
  );

  return (
    <div className="overflow-hidden rounded-[16px] border border-line bg-surface">
      {platform === "YOUTUBE" ? (
        <>
          {visual ?? <div className="flex aspect-video items-center justify-center bg-surface-alt text-[12px] text-muted">Add a video</div>}
          <div className="flex gap-2.5 px-3.5 py-3">
            <PlatformIcon platform="YOUTUBE" size={30} />
            <div className="min-w-0">
              <div className="line-clamp-2 text-[13px] font-semibold leading-snug">{title || <span className="text-muted">Video title</span>}</div>
              <div className="mt-0.5 text-[11px] text-muted">{name} · {format === "SHORT" ? "Short" : "Video"}</div>
            </div>
          </div>
        </>
      ) : platform === "INSTAGRAM" ? (
        <>
          {head}
          {visual ?? <div className="flex aspect-[4/5] items-center justify-center bg-surface-alt text-[12px] text-muted">Instagram needs an image or video</div>}
          <div className="flex gap-3.5 px-3.5 py-2.5 text-ink">
            <Heart size={18} />
            <MessageCircle size={18} />
            <Send size={18} />
          </div>
          <div className="pb-3.5">{text(125)}</div>
        </>
      ) : (
        <>
          {head}
          <div className="pb-3">{text(platform === "LINKEDIN" ? 210 : 260)}</div>
          {visual}
          <div className="flex gap-5 border-t border-line-soft px-3.5 py-2.5 text-[11.5px] font-medium text-muted">
            <span className="flex items-center gap-1.5">
              <ThumbsUp size={14} /> Like
            </span>
            <span className="flex items-center gap-1.5">
              <MessageCircle size={14} /> Comment
            </span>
            <span className="flex items-center gap-1.5">
              <Send size={14} /> Share
            </span>
          </div>
        </>
      )}
    </div>
  );
}

function safeHost(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}
