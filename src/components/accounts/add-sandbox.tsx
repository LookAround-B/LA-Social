"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import type { Platform } from "@prisma/client";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { addSandboxAccount } from "@/actions/accounts";
import { PLATFORMS, PLATFORM_ORDER } from "@/lib/platforms";
import { toast } from "@/lib/toast";

export function AddSandboxAccount({ brands }: { brands: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [brandId, setBrandId] = useState(brands[0]?.id ?? "");
  const [platform, setPlatform] = useState<Platform>("INSTAGRAM");
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [pending, start] = useTransition();

  if (!open) return <Button label="Add a sandbox account" icon={<Icon icon={FlaskConical} size="sm" />} onClick={() => setOpen(true)} />;

  return (
    <Card variant="muted">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await addSandboxAccount({ brandId, platform, displayName: name, handle });
            if (!r.ok) toast(r.error, false);
            else {
              toast(r.message ?? "Added.");
              setName("");
              setHandle("");
              setOpen(false);
              router.refresh();
            }
          });
        }}
      >
        <Grid columns={{ minWidth: 180, max: 4 }} gap={3} align="end">
          <Selector label="Brand" value={brandId} onChange={(v) => setBrandId(v ?? "")} options={brands.map((b) => ({ value: b.id, label: b.name }))} />
          <Selector label="Platform" value={platform} onChange={(v) => v && setPlatform(v as Platform)} options={PLATFORM_ORDER.map((p) => ({ value: p, label: PLATFORMS[p].label }))} />
          <TextInput label="Account name" isRequired value={name} onChange={setName} placeholder="GoLookAround" />
          <TextInput label="Handle" isOptional value={handle} onChange={setHandle} placeholder="@golookaround" />
        </Grid>
        <HStack gap={2} justify="end" paddingBlockStart={3}>
          <Button variant="ghost" label="Cancel" onClick={() => setOpen(false)} />
          <Button type="submit" variant="primary" label="Add" isLoading={pending} isDisabled={!name.trim()} />
        </HStack>
      </form>
    </Card>
  );
}
