"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";

type Filters = { action?: string; user?: string; from?: string; to?: string };

export function AuditFilters({ initial, actions, actors }: { initial: Filters; actions: { value: string; label: string }[]; actors: { value: string; label: string }[] }) {
  const router = useRouter();
  const [f, setF] = useState<Filters>(initial);
  const set = (k: keyof Filters) => (v: string | null | undefined) => setF((x) => ({ ...x, [k]: v || undefined }));
  const apply = () => router.push(`/settings/audit?${new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][])}`);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <Grid columns={{ minWidth: 180, max: 5 }} gap={3} align="end">
        <Selector label="Action" hasSearch hasClear placeholder="All actions" value={f.action ?? null} onChange={set("action")} options={actions} />
        <Selector label="Person" hasSearch hasClear placeholder="Everyone" value={f.user ?? null} onChange={set("user")} options={actors} />
        <DateInput label="From" value={f.from as never} onChange={set("from")} />
        <DateInput label="To" value={f.to as never} onChange={set("to")} />
        <HStack gap={2}>
          <Button type="submit" variant="primary" label="Filter" />
          <Button href="/settings/audit" variant="ghost" label="Clear" />
        </HStack>
      </Grid>
    </form>
  );
}
