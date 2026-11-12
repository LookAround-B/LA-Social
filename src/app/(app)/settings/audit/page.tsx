import Link from "next/link";
import { redirect } from "next/navigation";
import { Download } from "lucide-react";
import { db } from "@/lib/db";
import { can, getAppContext } from "@/lib/access";
import { auditWhere } from "@/lib/audit-query";
import { AUDIT_LABELS } from "@/lib/audit";
import { fmtDateTime } from "@/lib/time";
import { BrandDot, EmptyState, PageHeader } from "@/components/ui";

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
    <>
      <PageHeader
        title="Audit log"
        subtitle="Every sign-in, permission change, connection, approval and publish. Records can't be edited or deleted."
        actions={
          ctx.user.isSuperAdmin && (
            <a href={`/api/audit/export${exportQs ? `?${exportQs}` : ""}`} className="btn btn-outline">
              <Download size={15} /> Export CSV
            </a>
          )
        }
      />
      <form action="/settings/audit" className="card mb-4 grid grid-cols-1 items-end gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_160px_160px_auto]">
        <div>
          <label className="label">Action</label>
          <select name="action" defaultValue={sp.action ?? ""} className="select">
            <option value="">All actions</option>
            {Object.entries(AUDIT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Person</label>
          <select name="user" defaultValue={sp.user ?? ""} className="select">
            <option value="">Everyone</option>
            {actors.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">From</label>
          <input type="date" name="from" defaultValue={sp.from} className="input" />
        </div>
        <div>
          <label className="label">To</label>
          <input type="date" name="to" defaultValue={sp.to} className="input" />
        </div>
        <div className="flex gap-2">
          <button className="btn btn-primary">Filter</button>
          <Link href="/settings/audit" className="btn btn-ghost">Clear</Link>
        </div>
      </form>
      <div className="card overflow-hidden">
        {events.length === 0 ? (
          <EmptyState title="No matching events" />
        ) : (
          <>
            <div className="list-head hidden grid-cols-[150px_180px_1fr_160px] gap-4 px-6 py-3 md:grid">
              <span>When</span>
              <span>Who</span>
              <span>What</span>
              <span>Brand</span>
            </div>
            {events.map((e) => (
              <div key={e.id} className="list-row grid grid-cols-1 gap-1 px-6 py-3 text-[13px] md:grid-cols-[150px_180px_1fr_160px] md:gap-4">
                <span className="text-ink-2">{fmtDateTime(e.at)}</span>
                <span className="font-medium">{e.actor?.name ?? "System"}</span>
                <span>
                  <span className="font-semibold">{AUDIT_LABELS[e.action] ?? e.action}</span>
                  {e.metadata && typeof e.metadata === "object" && <span className="ml-2 font-mono text-[11.5px] text-muted">{summarise(e.metadata as Record<string, unknown>)}</span>}
                </span>
                <span className="flex items-center gap-1.5 text-ink-2">
                  {e.brandId && brands[e.brandId] ? (
                    <>
                      <BrandDot color={brands[e.brandId].color} size={7} /> {brands[e.brandId].name}
                    </>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </span>
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}

function summarise(m: Record<string, unknown>) {
  return Object.entries(m)
    .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${String(v).slice(0, 60)}`)
    .join(" · ");
}
