import type { ContentType } from "@prisma/client";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import { AppIcon } from "@/components/app-icon";

type Asset = { url: string; kind: string; name: string } | null | undefined;

/** Small square preview for a post: its first image or video frame, or a text/link tile. */
export function PostThumb({ asset, contentType, size = 48 }: { asset: Asset; contentType: ContentType; color?: string; size?: number }) {
  return (
    <Card padding={0} width={size} height={size} variant={asset ? "default" : "blue"}>
      {asset?.kind === "IMAGE" || asset?.kind === "VIDEO" ? (
        <AspectRatio ratio={1} fit="cover">
          {asset.kind === "IMAGE" ? (
            // eslint-disable-next-line @next/next/no-img-element -- user media from Blob/local storage; dimensions are tiny and fixed
            <img src={asset.url} alt="" />
          ) : (
            <video src={asset.url} muted preload="metadata" aria-label="Video" />
          )}
        </AspectRatio>
      ) : (
        <Center height="100%">
          <AppIcon name={contentType === "LINK" ? "Link2" : "FileText"} size={size >= 56 ? "md" : "sm"} color="accent" />
        </Center>
      )}
    </Card>
  );
}
