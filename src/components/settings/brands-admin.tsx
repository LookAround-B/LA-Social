"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Building2, Plus } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Section } from "@astryxdesign/core/Section";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { createOrganisation, type BrandInputT } from "@/actions/admin";
import { toast } from "@/lib/toast";
import { BrandDot, Pill } from "@/components/ui";
import { BrandForm } from "./brand-form";
import { StackItem } from "@astryxdesign/core/Stack";

export type OrgRow = {
  id: string;
  name: string;
  description: string | null;
  canAddBrand: boolean;
  brands: { id: string; name: string; status: string; approvalRequired: boolean; accounts: number; posts: number; canEdit: boolean; canArchive: boolean; form: BrandInputT }[];
};

export function BrandsAdmin({ orgs, isSuperAdmin }: { orgs: OrgRow[]; isSuperAdmin: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);

  return (
    <VStack gap={4}>
      {orgs.map((o) => (
        <Card key={o.id} padding={0}>
          <HStack gap={3} align="center" wrap="wrap" padding={4}>
            <Card variant="blue" padding={2}>
              <Icon icon={Building2} size="md" color="accent" />
            </Card>
            <StackItem size="fill"><VStack gap={0}>
              <Heading level={2}>{o.name}</Heading>
              {o.description && <Text type="supporting">{o.description}</Text>}
            </VStack></StackItem>
            {o.canAddBrand && <Button size="sm" label="Add brand" icon={<Icon icon={Plus} size="sm" />} onClick={() => setAdding(adding === o.id ? null : o.id)} />}
          </HStack>
          {adding === o.id && (
            <Section variant="muted" dividers={["top"]}>
              <BrandForm mode="create" orgId={o.id} onDone={() => setAdding(null)} />
            </Section>
          )}
          {o.brands.map((b) => (
            <Section key={b.id} padding={0} dividers={["top"]}>
              <VStack paddingInline={4} paddingBlock={3}>
                <Collapsible
                  isOpen={open === b.id && b.canEdit}
                  isDisabled={!b.canEdit}
                  onOpenChange={(isOpen) => setOpen(isOpen ? b.id : null)}
                  trigger={
                    <HStack gap={3} align="center" width="100%">
                      <BrandDot color={b.form.color} size={11} />
                      <StackItem size="fill"><VStack gap={0}>
                        <Text weight="semibold">{b.name}</Text>
                        <Text type="supporting">
                          {b.accounts} account{b.accounts === 1 ? "" : "s"} · {b.posts} post{b.posts === 1 ? "" : "s"} · {b.form.timezone}
                        </Text>
                      </VStack></StackItem>
                      {b.status === "ARCHIVED" ? <Pill tone="slate">Archived</Pill> : b.approvalRequired ? <Pill tone="amber">Approval on</Pill> : <Pill tone="green">No approval</Pill>}
                    </HStack>
                  }
                >
                  <VStack paddingBlockStart={4}>
                    <BrandForm mode="edit" brandId={b.id} initial={b.form} canArchive={b.canArchive && b.status !== "ARCHIVED"} onDone={() => setOpen(null)} />
                  </VStack>
                </Collapsible>
              </VStack>
            </Section>
          ))}
          {o.brands.length === 0 && (
            <>
              <Divider />
              <VStack padding={4}>
                <Text color="secondary">No brands yet.</Text>
              </VStack>
            </>
          )}
        </Card>
      ))}
      {isSuperAdmin && <NewOrg />}
    </VStack>
  );
}

function NewOrg() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [pending, start] = useTransition();
  if (!open)
    return (
      <HStack>
        <Button label="New organisation" icon={<Icon icon={Plus} size="sm" />} onClick={() => setOpen(true)} />
      </HStack>
    );
  return (
    <Card>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await createOrganisation(name, desc);
            if (!r.ok) return toast(r.error, false);
            toast(r.message ?? "Created.");
            setOpen(false);
            setName("");
            setDesc("");
            router.refresh();
          });
        }}
      >
        <Grid columns={{ minWidth: 240, max: 3 }} gap={3} align="end">
          <TextInput label="Organisation name" isRequired value={name} onChange={setName} />
          <TextInput label="Description" value={desc} onChange={setDesc} />
          <HStack gap={2}>
            <Button variant="ghost" label="Cancel" onClick={() => setOpen(false)} />
            <Button type="submit" variant="primary" label="Create" isLoading={pending} />
          </HStack>
        </Grid>
      </form>
    </Card>
  );
}
