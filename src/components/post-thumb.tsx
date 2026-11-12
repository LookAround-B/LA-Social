import { FileText, Link2, Play } from "lucide-react";
import type { ContentType } from "@prisma/client";

type Asset = { url: string; kind: string; name: string } | null | undefined;

/** Small square preview for a post: its first image, a video tile, or a text/link tile. */
export function PostThumb({ asset, contentType, color = "#2563EB", size = 48 }: { asset: Asset; contentType: ContentType; color?: string; size?: number }) {
  const style = { width: size, height: size, borderRadius: Math.round(size * 0.25) };
  if (asset?.kind === "IMAGE") {
    // eslint-disable-next-line @next/next/no-img-element -- user media from Blob/local storage; dimensions are tiny and fixed
    return <img src={asset.url} alt="" className="shrink-0 border border-line object-cover" style={style} />;
  }
  if (asset?.kind === "VIDEO") {
    return (
      <span className="relative flex shrink-0 items-center justify-center overflow-hidden bg-[#13152B] text-white" style={style}>
        <video src={asset.url} className="absolute inset-0 h-full w-full object-cover opacity-70" muted preload="metadata" />
        <Play size={size * 0.34} className="relative" fill="white" />
      </span>
    );
  }
  return (
    <span className="flex shrink-0 items-center justify-center text-white" style={{ ...style, background: `linear-gradient(135deg, ${color}, #13152B)` }}>
      {contentType === "LINK" ? <Link2 size={size * 0.38} /> : <FileText size={size * 0.38} />}
    </span>
  );
}
