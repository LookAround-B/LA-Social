"use client";

import { useState, useTransition } from "react";
import { PlugZap } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import type { Platform } from "@prisma/client";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { startConnect } from "@/actions/connect";
import { toast } from "@/lib/toast";
import { PlatformIcon } from "@/components/ui";
import { StackItem } from "@astryxdesign/core/Stack";

export type ConnectOption = { provider: string; title: string; detail: string; platforms: Platform[]; ready: boolean; needs: string };

/** Sends the admin to the platform's own sign-in page (ACC-01). */
export function ConnectButton({ brandId, provider, label, disabled, title, width }: { brandId: string; provider: string; label: string; disabled?: boolean; title?: string; width?: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="primary"
      size="sm"
      width={width}
      label={label}
      icon={<Icon icon={PlugZap} size="xsm" />}
      tooltip={title}
      isLoading={pending}
      isDisabled={disabled}
      onClick={() =>
        start(async () => {
          const r = await startConnect(brandId, provider);
          if (r && !r.ok) toast(r.error, false);
        })
      }
    />
  );
}

export function ConnectPanel({ brands, options }: { brands: { id: string; name: string }[]; options: ConnectOption[] }) {
  const [brandId, setBrandId] = useState(brands.length === 1 ? brands[0].id : "");
  return (
    <VStack gap={4}>
      <Selector label="For which brand?" placeholder="Choose a brand…" width={320} value={brandId || undefined} onChange={(v) => setBrandId(v ?? "")} options={brands.map((b) => ({ value: b.id, label: b.name }))} />
      <Grid columns={{ minWidth: 260, max: 3 }} gap={3}>
        {options.map((o) => (
          <Card key={o.provider} variant="muted">
            <VStack gap={3} height="100%">
              <HStack gap={2} align="center">
                <HStack gap={1}>
                  {o.platforms.map((p) => (
                    <PlatformIcon key={p} platform={p} size={30} />
                  ))}
                </HStack>
                <Text weight="semibold">{o.title}</Text>
              </HStack>
              <StackItem size="fill"><Text type="supporting">
                {o.detail}
              </Text></StackItem>
              <ConnectButton brandId={brandId} provider={o.provider} width="100%" label={`Connect ${o.title}`} disabled={!o.ready || !brandId} title={!o.ready ? o.needs : !brandId ? "Choose a brand first" : undefined} />
              {!o.ready && <Text type="supporting">{o.needs}</Text>}
            </VStack>
          </Card>
        ))}
      </Grid>
    </VStack>
  );
}
