"use client";

import { Globe2, Heart, MessageCircle, Play, Send, ThumbsUp } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import type { Platform } from "@prisma/client";
import type { LibraryAsset } from "@/actions/media";
import { PlatformIcon } from "@/components/ui";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack } from "@astryxdesign/core/HStack";
import { StackItem } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";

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
  const ratio = vertical ? 9 / 14 : platform === "YOUTUBE" ? 16 / 9 : first?.width && first.height ? first.width / first.height : 4 / 5;
  const head = (
    <HStack gap={2} align="center" paddingInline={3} paddingBlock={3}>
      <PlatformIcon platform={platform} size={30} />
      <StackItem size="fill">
        <VStack gap={0}>
          <Text size="sm" weight="semibold" color="primary" maxLines={1}>
            {platform === "INSTAGRAM" ? (handle ?? name).replace(/^@/, "") : name}
          </Text>
          <HStack gap={1} align="center">
            <Text size="2xs" color="secondary">
              {platform === "LINKEDIN" ? "Company page · now" : "Just now"}
            </Text>
            {platform === "FACEBOOK" && <Icon icon={Globe2} size="xsm" color="secondary" />}
          </HStack>
        </VStack>
      </StackItem>
    </HStack>
  );

  const visual = first ? (
    <VStack gap={1}>
      <Center axis="horizontal">
        {/* Cap tall media at about 420px high, like the apps do. */}
        <VStack width={ratio < 1 ? Math.round(420 * ratio) : "100%"}>
          <AspectRatio ratio={ratio} fit="cover">
            {first.kind === "IMAGE" ? (
              // eslint-disable-next-line @next/next/no-img-element -- preview of user media
              <img src={first.url} alt="" />
            ) : platform === "YOUTUBE" && thumbnail ? (
              // eslint-disable-next-line @next/next/no-img-element -- preview of user media
              <img src={thumbnail.url} alt="" />
            ) : (
              <video src={first.url} muted preload="metadata" aria-label="Video" />
            )}
          </AspectRatio>
        </VStack>
      </Center>
      {(media.length > 1 || first.kind === "VIDEO") && (
        <HStack gap={1} align="center" paddingInline={3}>
          {first.kind === "VIDEO" && <Icon icon={Play} size="xsm" color="secondary" />}
          <Text size="2xs" color="secondary">
            {first.kind === "VIDEO" ? "Video" : ""}
            {media.length > 1 ? `${first.kind === "VIDEO" ? " · " : ""}1/${media.length}` : ""}
          </Text>
        </HStack>
      )}
    </VStack>
  ) : linkUrl ? (
    <VStack paddingInline={3} paddingBlockEnd={3}>
      <Card padding={0}>
        <Card variant="blue" height={96} padding={0}>
          {null}
        </Card>
        <VStack paddingInline={3} paddingBlock={2}>
          <Text size="xsm" color="secondary">
            {safeHost(linkUrl)}
          </Text>
        </VStack>
      </Card>
    </VStack>
  ) : null;

  const text = (limit: number) => {
    const shown = caption.length > limit ? `${caption.slice(0, limit)}…` : caption;
    const lines = shown.split("\n");
    return (
      <VStack gap={0} paddingInline={3}>
        {caption ? (
          lines.map((line, n) => (
            <Text key={n} size="sm" color="primary" display="block" wordBreak="break-word">
              {line || "\u00a0"}
              {n === lines.length - 1 && caption.length > limit && <Text color="secondary"> more</Text>}
            </Text>
          ))
        ) : (
          <Text size="sm" color="secondary">
            Your caption will appear here.
          </Text>
        )}
      </VStack>
    );
  };

  const placeholder = (label: string, r: number) => (
    <Card variant="muted" padding={0}>
      <AspectRatio ratio={r} fit="center">
        <Text size="xsm" color="secondary">
          {label}
        </Text>
      </AspectRatio>
    </Card>
  );

  return (
    <Card padding={0}>
      {platform === "YOUTUBE" ? (
        <VStack gap={0}>
          {visual ?? placeholder("Add a video", 16 / 9)}
          <HStack gap={2} paddingInline={3} paddingBlock={3}>
            <PlatformIcon platform="YOUTUBE" size={30} />
            <StackItem size="fill">
              <VStack gap={0.5}>
                <Text size="sm" weight="semibold" color={title ? "primary" : "secondary"} maxLines={2}>
                  {title || "Video title"}
                </Text>
                <Text size="xsm" color="secondary">
                  {name} · {format === "SHORT" ? "Short" : "Video"}
                </Text>
              </VStack>
            </StackItem>
          </HStack>
        </VStack>
      ) : platform === "INSTAGRAM" ? (
        <VStack gap={0} paddingBlockEnd={3}>
          {head}
          {visual ?? placeholder("Instagram needs an image or video", 4 / 5)}
          <HStack gap={3} paddingInline={3} paddingBlock={2}>
            <Icon icon={Heart} size="md" color="primary" />
            <Icon icon={MessageCircle} size="md" color="primary" />
            <Icon icon={Send} size="md" color="primary" />
          </HStack>
          {text(125)}
        </VStack>
      ) : (
        <VStack gap={0}>
          {head}
          <VStack paddingBlockEnd={3}>{text(platform === "LINKEDIN" ? 210 : 260)}</VStack>
          {visual}
          <Divider />
          <HStack gap={5} paddingInline={3} paddingBlock={2}>
            {(
              [
                [ThumbsUp, "Like"],
                [MessageCircle, "Comment"],
                [Send, "Share"],
              ] as const
            ).map(([glyph, label]) => (
              <HStack key={label} gap={1.5} align="center">
                <Icon icon={glyph} size="sm" color="secondary" />
                <Text size="xsm" weight="medium" color="secondary">
                  {label}
                </Text>
              </HStack>
            ))}
          </HStack>
        </VStack>
      )}
    </Card>
  );
}

function safeHost(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}
