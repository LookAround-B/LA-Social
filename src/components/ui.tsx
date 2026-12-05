import type { Platform } from "@prisma/client";
import type { ReactNode } from "react";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState as AxEmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { StackItem } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { PLATFORMS } from "@/lib/platforms";
import type { Tone } from "@/lib/status";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <HStack gap={4} justify="between" align="end" wrap="wrap">
      <StackItem size="fill">
        <VStack gap={1}>
          <Heading level={1}>{title}</Heading>
          {subtitle && <Text color="secondary">{subtitle}</Text>}
        </VStack>
      </StackItem>
      {actions && (
        <HStack gap={2} align="center" wrap="wrap">
          {actions}
        </HStack>
      )}
    </HStack>
  );
}

const BADGE: Record<Tone, "green" | "blue" | "orange" | "red" | "neutral" | "purple"> = {
  green: "green",
  blue: "blue",
  amber: "orange",
  red: "red",
  slate: "neutral",
  violet: "purple",
};

export function Pill({ tone, children }: { tone: Tone; children: ReactNode; dot?: boolean }) {
  return <Badge variant={BADGE[tone]} label={children} />;
}

export function StatusPill({ status }: { status: { label: string; tone: Tone } }) {
  return <Pill tone={status.tone}>{status.label}</Pill>;
}

/** Platform marks: small SVG tiles in public/platforms, in each platform's own colours. */
export function PlatformIcon({ platform, size = 22 }: { platform: Platform; size?: number }) {
  const label = PLATFORMS[platform].label;
  // eslint-disable-next-line @next/next/no-img-element -- tiny static SVG mark
  return <img src={`/platforms/${platform.toLowerCase()}.svg`} width={size} height={size} alt={label} title={label} />;
}

const SWATCH = decodeURIComponent("%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 2 2'%3E%3Ccircle cx='1' cy='1' r='1' fill='COLOR'/%3E%3C/svg%3E");

/** A brand's own colour (user data, so not a theme token): drawn as a tiny SVG so it needs no inline style. */
export function BrandDot({ color, size = 9 }: { color: string; size?: number }) {
  const src = `data:image/svg+xml,${encodeURIComponent(SWATCH.replace("COLOR", color))}`;
  // eslint-disable-next-line @next/next/no-img-element -- generated colour swatch
  return <img src={src} width={size} height={size} alt="" />;
}

const AVATAR_SIZES = [16, 20, 24, 32, 36, 40, 48, 60, 64] as const;

export function Initials({ name, size = 36 }: { name: string; size?: number; color?: string }) {
  const snapped = AVATAR_SIZES.reduce((a, b) => (Math.abs(b - size) < Math.abs(a - size) ? b : a));
  return <Avatar name={name} size={snapped} tooltip={false} />;
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return <AxEmptyState icon={icon} title={title} description={body} actions={action} />;
}

const BANNER = { blue: "info", amber: "warning", red: "error" } as const;

export function Notice({ tone = "blue", title, children }: { tone?: "blue" | "amber" | "red"; title?: string; children: ReactNode }) {
  return title ? (
    <Banner status={BANNER[tone]} title={title} description={children} />
  ) : (
    <Banner status={BANNER[tone]} title={children} />
  );
}

export function Stat({ label, value, note, icon }: { label: string; value: ReactNode; note?: ReactNode; icon: ReactNode; tint?: string; ink?: string }) {
  return (
    <Card>
      <VStack gap={2}>
        <Text color="accent">{icon}</Text>
        <Text type="display-3" weight="bold">
          {value}
        </Text>
        <Text color="secondary" weight="medium">
          {label}
        </Text>
        {note && <Text type="supporting">{note}</Text>}
      </VStack>
    </Card>
  );
}
