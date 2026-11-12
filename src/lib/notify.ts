import { db } from "./db";

// In-app notifications (NTF-01, NTF-02). Email for failures and reconnections
// (NTF-04) plugs in here once an email provider is configured.

export type NotificationType =
  | "post.published"
  | "post.failed"
  | "approval.requested"
  | "approval.approved"
  | "approval.rejected"
  | "account.reconnect"
  | "system";

type Payload = { type: NotificationType; title: string; body?: string; link?: string; brandId?: string | null };

export async function notifyUsers(userIds: string[], p: Payload) {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return;
  await db.notification.createMany({
    data: unique.map((userId) => ({ userId, type: p.type, title: p.title, body: p.body, link: p.link, brandId: p.brandId ?? null })),
  });
}

/** Admins of a brand: brand-level or org-level ADMIN, plus every Super Admin. */
export async function brandAdminIds(brandId: string): Promise<string[]> {
  const brand = await db.brand.findUnique({ where: { id: brandId }, select: { orgId: true } });
  if (!brand) return [];
  const [members, supers] = await Promise.all([
    db.membership.findMany({
      where: { role: "ADMIN", user: { status: "ACTIVE" }, OR: [{ brandId }, { orgId: brand.orgId, brandId: null }] },
      select: { userId: true },
    }),
    db.user.findMany({ where: { isSuperAdmin: true, status: "ACTIVE" }, select: { id: true } }),
  ]);
  return [...members.map((m) => m.userId), ...supers.map((u) => u.id)];
}

export async function notifyBrandAdmins(brandId: string, p: Payload, exceptUserId?: string) {
  const ids = (await brandAdminIds(brandId)).filter((id) => id !== exceptUserId);
  await notifyUsers(ids, { ...p, brandId });
}
