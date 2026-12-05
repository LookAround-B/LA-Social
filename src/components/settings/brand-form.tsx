"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Field } from "@astryxdesign/core/Field";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { archiveBrand, createBrand, updateBrand, type BrandInputT } from "@/actions/admin";
import { TIMEZONES } from "@/lib/time";
import { toast } from "@/lib/toast";
import { GridSpan } from "@astryxdesign/core/Grid";
import { StackItem } from "@astryxdesign/core/Stack";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { VStack } from "@astryxdesign/core/VStack";
import { BrandDot } from "@/components/ui";

// Brand colours are user data (shown as the brand's dot everywhere), not theme tokens.
const SWATCHES = ["#2563EB", "#4F46E5", "#7C3AED", "#0E9F6E", "#0E7490", "#D97706", "#DC2626", "#DB2777", "#13152B"];

export function BrandForm({
  mode,
  orgId,
  brandId,
  initial,
  canArchive,
  onDone,
}: {
  mode: "create" | "edit";
  orgId?: string;
  brandId?: string;
  initial?: BrandInputT;
  canArchive?: boolean;
  onDone?: () => void;
}) {
  const router = useRouter();
  const [v, setV] = useState<BrandInputT>(
    initial ?? { name: "", description: "", color: "#2563EB", timezone: "Asia/Kolkata", approvalRequired: false, allowSelfApproval: false, defaultHashtags: "", guidelines: "" },
  );
  const [pending, start] = useTransition();
  const [confirmArchive, setConfirmArchive] = useState(false);
  const set = (p: Partial<BrandInputT>) => setV((x) => ({ ...x, ...p }));

  const submit = () =>
    start(async () => {
      const r = mode === "create" ? await createBrand(orgId!, v) : await updateBrand(brandId!, v);
      if (!r.ok) return toast(r.error, false);
      toast(r.message ?? "Saved.");
      onDone?.();
      router.refresh();
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Grid columns={{ minWidth: 280, max: 2 }} gap={4}>
        <TextInput label="Name" isRequired value={v.name} onChange={(name) => set({ name: name.slice(0, 60) })} />
        <Selector label="Timezone" hasSearch value={v.timezone} onChange={(timezone) => timezone && set({ timezone })} options={[...TIMEZONES]} />
        <GridSpan columns="full">
          <TextInput label="Description" value={v.description} onChange={(description) => set({ description: description.slice(0, 500) })} />
        </GridSpan>
        <VStack gap={2}>
          <Field label="Colour" inputID="brand-colour" isGroupLabel>
            <HStack gap={1} align="center" wrap="wrap">
              {SWATCHES.map((c) => (
                <ToggleButton
                  key={c}
                  label={c}
                  isIconOnly
                  size="sm"
                  icon={<BrandDot color={c} size={18} />}
                  isPressed={v.color.toLowerCase() === c.toLowerCase()}
                  onPressedChange={() => set({ color: c })}
                />
              ))}
            </HStack>
          </Field>
          <TextInput
            label="Custom colour"
            isLabelHidden
            size="sm"
            value={v.color}
            onChange={(color) => set({ color })}
            placeholder="#2563EB"
            status={/^#[0-9a-f]{6}$/i.test(v.color) ? undefined : { type: "error", message: "Use a hex colour like #2563EB." }}
          />
        </VStack>
        <TextInput label="Default hashtags" value={v.defaultHashtags} onChange={(defaultHashtags) => set({ defaultHashtags })} placeholder="#GoLookAround #Travel" />
        <CheckboxInput
          label="Require approval"
          description="Posts must be approved by an Admin before they can be scheduled (APR-01)."
          value={v.approvalRequired}
          onChange={(approvalRequired) => set({ approvalRequired })}
        />
        <CheckboxInput
          label="Allow self-approval"
          description="For small teams: an Admin may approve their own posts (APR-05)."
          value={v.allowSelfApproval}
          isDisabled={!v.approvalRequired}
          onChange={(allowSelfApproval) => set({ allowSelfApproval })}
        />
        <GridSpan columns="full">
          <TextArea
            label="Brand guidelines"
            rows={5}
            value={v.guidelines}
            onChange={(guidelines) => set({ guidelines })}
            placeholder="Tone of voice, words we use and avoid, emoji policy, mandatory disclaimers…"
            description="Shown inside the editor, and later given to the AI assistant as context (ORG-07)."
          />
        </GridSpan>
        <GridSpan columns="full">
        <HStack gap={2} align="center" wrap="wrap">
          <Button type="submit" variant="primary" label={mode === "create" ? "Create brand" : "Save brand"} isLoading={pending} />
          {onDone && <Button variant="ghost" label="Cancel" onClick={onDone} />}
          {mode === "edit" && canArchive && (
            <>
              <StackItem size="fill" />
              <Button variant="destructive" label="Archive brand" isDisabled={pending} onClick={() => setConfirmArchive(true)} />
            </>
          )}
        </HStack>
        </GridSpan>
      </Grid>
      <AlertDialog
        isOpen={confirmArchive}
        onOpenChange={setConfirmArchive}
        title={`Archive ${v.name}?`}
        description="Publishing stops; history, analytics and audit records are kept."
        actionLabel="Archive brand"
        isActionLoading={pending}
        onAction={() =>
          start(async () => {
            const r = await archiveBrand(brandId!);
            setConfirmArchive(false);
            if (!r.ok) return toast(r.error, false);
            toast(r.message ?? "Archived.");
            router.refresh();
          })
        }
      />
    </form>
  );
}
