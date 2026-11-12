import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getAppContext } from "@/lib/access";
import { audit } from "@/lib/audit";
import { auditWhere } from "@/lib/audit-query";

// ADM-02: Super Admins can export the audit log as CSV.
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user?.isSuperAdmin) return new Response("Forbidden", { status: 403 });
  const ctx = await getAppContext();
  const url = new URL(request.url);
  const sp = Object.fromEntries(url.searchParams.entries());
  const events = await db.auditEvent.findMany({ where: auditWhere(ctx, sp), include: { actor: true }, orderBy: { at: "desc" }, take: 50_000 });
  const brands = Object.fromEntries(ctx.brands.map((b) => [b.id, b.name]));
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [
    ["time_utc", "actor", "actor_email", "action", "brand", "target_type", "target_id", "metadata"].join(","),
    ...events.map((e) => [e.at.toISOString(), e.actor?.name ?? "System", e.actor?.email ?? "", e.action, e.brandId ? (brands[e.brandId] ?? e.brandId) : "", e.targetType ?? "", e.targetId ?? "", JSON.stringify(e.metadata ?? {})].map(esc).join(",")),
  ];
  await audit({ actorId: user.id, action: "audit.export", metadata: { rows: events.length } });
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="lookaround-social-audit-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
