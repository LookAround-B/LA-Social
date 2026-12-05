import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Code } from "@astryxdesign/core/Code";
import { HStack } from "@astryxdesign/core/HStack";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { redirect } from "next/navigation";
import { AppIcon } from "@/components/app-icon";
import { db } from "@/lib/db";
import { can, getAppContext } from "@/lib/access";
import { auditWhere } from "@/lib/audit-query";
import { AUDIT_LABELS } from "@/lib/audit";
import { fmtDateTime } from "@/lib/time";
import { BrandDot, EmptyState, PageHeader } from "@/components/ui";
import { AuditFilters } from "@/components/settings/audit-filters";

export const metadata = { title: "Audit log" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ action?: string; user?: string; from?: string; to?: string }> }) {
  const ctx = await getAppContext();
  if (!can(ctx.topRole, "audit.view")) redirect("/");
  const sp = await searchParams;
  const where = auditWhere(ctx, sp);
  const [events, actors] = await Promise.all([
    db.auditEvent.findMany({ where, include: { actor: true }, orderBy: { at: "desc" }, take: 200 }),
    db.user.findMany({ where: { auditEvents: { some: {} } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const brands = Object.fromEntries(ctx.brands.map((b) => [b.id, b]));
  const exportQs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <VStack gap={6}>
      <PageHeader
        title="Audit log"
        subtitle="Every sign-in, permission change, connection, approval and publish. Records can't be edited or deleted."
        actions={ctx.user.isSuperAdmin && <Button href={`/api/audit/export${exportQs ? `?${exportQs}` : ""}`} label="Export CSV" icon={<AppIcon name="Download" size="sm" />} />}
      />
      <Card>
        <AuditFilters
          initial={sp}
          actions={Object.entries(AUDIT_LABELS).map(([value, label]) => ({ value, label }))}
          actors={actors.map((a) => ({ value: a.id, label: a.name }))}
        />
      </Card>
      <Card padding={0}>
        {events.length === 0 ? (
          <EmptyState title="No matching events" />
        ) : (
          <Table hasHover density="compact">
            <TableHeader>
              <TableRow>
                <TableHeaderCell>When</TableHeaderCell>
                <TableHeaderCell>Who</TableHeaderCell>
                <TableHeaderCell>What</TableHeaderCell>
                <TableHeaderCell>Brand</TableHeaderCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>
                    <Text color="secondary">{fmtDateTime(e.at)}</Text>
                  </TableCell>
                  <TableCell>
                    <Text weight="medium">{e.actor?.name ?? "System"}</Text>
                  </TableCell>
                  <TableCell>
                    <VStack gap={0.5}>
                      <Text weight="semibold">{AUDIT_LABELS[e.action] ?? e.action}</Text>
                      {e.metadata && typeof e.metadata === "object" && <Code color="secondary">{summarise(e.metadata as Record<string, unknown>)}</Code>}
                    </VStack>
                  </TableCell>
                  <TableCell>
                    {e.brandId && brands[e.brandId] ? (
                      <HStack gap={1.5} align="center">
                        <BrandDot color={brands[e.brandId].color} size={7} />
                        <Text color="secondary">{brands[e.brandId].name}</Text>
                      </HStack>
                    ) : (
                      <Text color="secondary">—</Text>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </VStack>
  );
}

function summarise(m: Record<string, unknown>) {
  return Object.entries(m)
    .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${String(v).slice(0, 60)}`)
    .join(" · ");
}
