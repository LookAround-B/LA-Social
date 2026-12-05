"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Platform } from "@prisma/client";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { HStack } from "@astryxdesign/core/HStack";
import { List, ListItem } from "@astryxdesign/core/List";
import { cancelConnect, confirmConnect } from "@/actions/connect";
import { PLATFORMS } from "@/lib/platforms";
import { toast } from "@/lib/toast";
import { Pill, PlatformIcon } from "@/components/ui";

export type Choice = { key: string; platform: Platform; name: string; handle: string | null; avatarUrl: string | null; state: "new" | "reconnect" | "other" };

export function PickAccounts({ pendingId, choices, brandName }: { pendingId: string; choices: Choice[]; brandName: string }) {
  const router = useRouter();
  // Accounts already on this brand stay ticked so reconnecting is one click; new ones are a deliberate choice.
  const [picked, setPicked] = useState<string[]>(choices.filter((c) => c.state === "reconnect" || (choices.length === 1 && c.state === "new")).map((c) => c.key));
  const [pending, start] = useTransition();
  const toggle = (key: string) => setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]));

  return (
    <>
      <Card padding={0}>
        <List hasDividers>
          {choices.map((c) => {
            const blocked = c.state === "other";
            return (
              <ListItem
                key={c.key}
                isDisabled={blocked || pending}
                startContent={
                  <HStack gap={3} align="center">
                    <CheckboxInput label={`Connect ${c.name}`} isLabelHidden value={picked.includes(c.key)} isDisabled={blocked || pending} onChange={() => toggle(c.key)} />
                    <PlatformIcon platform={c.platform} size={34} />
                  </HStack>
                }
                label={c.name}
                description={c.handle ?? PLATFORMS[c.platform].accountType}
                endContent={c.state === "reconnect" ? <Pill tone="blue">Already on {brandName}</Pill> : blocked ? <Pill tone="slate">On another brand</Pill> : undefined}
              />
            );
          })}
        </List>
      </Card>
      <HStack gap={2} wrap="wrap">
        <Button
          variant="primary"
          label={`Connect ${picked.length || ""} ${picked.length === 1 ? "account" : "accounts"}`}
          isLoading={pending}
          isDisabled={picked.length === 0}
          onClick={() =>
            start(async () => {
              const r = await confirmConnect(pendingId, picked);
              if (!r.ok) return toast(r.error, false);
              toast(r.message ?? "Connected.");
              router.push("/accounts");
            })
          }
        />
        <Button
          variant="ghost"
          label="Cancel"
          isDisabled={pending}
          onClick={() =>
            start(async () => {
              await cancelConnect(pendingId);
              router.push("/accounts");
            })
          }
        />
      </HStack>
    </>
  );
}
