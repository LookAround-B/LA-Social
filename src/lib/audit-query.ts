import type { Prisma } from "@prisma/client";
import { idsWith, type AppContext } from "./access";

/** Audit filters shared by the audit page and its CSV export. */
export function auditWhere(ctx: AppContext, sp: { action?: string; user?: string; from?: string; to?: string }): Prisma.AuditEventWhereInput {
  const brandIds = idsWith(ctx, "audit.view");
  return {
    // Super Admins also see org-level and sign-in events (no brand attached).
    ...(ctx.user.isSuperAdmin && !ctx.brand ? {} : { brandId: { in: brandIds } }),
    ...(sp.action ? { action: sp.action } : {}),
    ...(sp.user ? { actorId: sp.user } : {}),
    ...(sp.from || sp.to ? { at: { ...(sp.from ? { gte: new Date(`${sp.from}T00:00:00+05:30`) } : {}), ...(sp.to ? { lte: new Date(`${sp.to}T23:59:59+05:30`) } : {}) } } : {}),
  };
}
