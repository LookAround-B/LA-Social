import { cookies } from "next/headers";
import { cache } from "react";
import type { Brand, Organisation, Role } from "@prisma/client";
import { db } from "./db";
import { requireUser, type SessionUser } from "./auth";

// Roles and brand scoping (AUTH-03, AUTH-06, ORG-03, ORG-04). Every page and
// every server action resolves access through here — the UI hiding a button
// is never the only check.

export type EffectiveRole = "SUPER_ADMIN" | Role;

export const ROLE_RANK: Record<EffectiveRole, number> = {
  VIEWER: 1,
  CONTENT_MANAGER: 2,
  ADMIN: 3,
  SUPER_ADMIN: 4,
};

export const ROLE_LABEL: Record<EffectiveRole, string> = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Admin",
  CONTENT_MANAGER: "Content Manager",
  VIEWER: "Viewer",
};

export type Permission =
  | "post.view"
  | "post.edit"
  | "post.approve"
  | "media.edit"
  | "account.manage"
  | "brand.manage"
  | "user.manage"
  | "audit.view"
  | "system.view"
  | "org.manage"
  | "publisher.run";

const MIN_ROLE: Record<Permission, EffectiveRole> = {
  "post.view": "VIEWER",
  "post.edit": "CONTENT_MANAGER",
  "media.edit": "CONTENT_MANAGER",
  "post.approve": "ADMIN",
  "account.manage": "ADMIN",
  "brand.manage": "ADMIN",
  "user.manage": "ADMIN",
  "audit.view": "ADMIN",
  "system.view": "ADMIN",
  "org.manage": "SUPER_ADMIN",
  "publisher.run": "SUPER_ADMIN",
};

export function can(role: EffectiveRole | null | undefined, perm: Permission): boolean {
  if (!role) return false;
  return ROLE_RANK[role] >= ROLE_RANK[MIN_ROLE[perm]];
}

export type BrandAccess = Brand & { org: Organisation; role: EffectiveRole };

/** Every active brand the user can see, with their effective role on each. */
export const loadBrandAccess = cache(async (user: SessionUser): Promise<BrandAccess[]> => {
  if (user.isSuperAdmin) {
    const brands = await db.brand.findMany({
      where: { status: "ACTIVE", org: { status: "ACTIVE" } },
      include: { org: true },
      orderBy: [{ org: { name: "asc" } }, { name: "asc" }],
    });
    return brands.map((b) => ({ ...b, role: "SUPER_ADMIN" as const }));
  }
  const memberships = await db.membership.findMany({ where: { userId: user.id } });
  if (memberships.length === 0) return [];
  const orgIds = memberships.filter((m) => !m.brandId).map((m) => m.orgId);
  const brandIds = memberships.filter((m) => m.brandId).map((m) => m.brandId!);
  const brands = await db.brand.findMany({
    where: { status: "ACTIVE", org: { status: "ACTIVE" }, OR: [{ orgId: { in: orgIds } }, { id: { in: brandIds } }] },
    include: { org: true },
    orderBy: [{ org: { name: "asc" } }, { name: "asc" }],
  });
  return brands.map((b) => {
    // Highest of the org-wide role and any brand-specific role.
    const roles = memberships.filter((m) => m.brandId === b.id || (!m.brandId && m.orgId === b.orgId)).map((m) => m.role);
    const role = roles.sort((a, z) => ROLE_RANK[z] - ROLE_RANK[a])[0];
    return { ...b, role };
  });
});

export const BRAND_COOKIE = "las_brand";
export const ALL_BRANDS = "all";

export type AppContext = {
  user: SessionUser;
  brands: BrandAccess[];
  /** The brand picked in the switcher, or null for "All brands". */
  brand: BrandAccess | null;
  /** Brand ids the current view covers. */
  scopeIds: string[];
  /** Highest role the user holds anywhere — used to decide which nav items exist. */
  topRole: EffectiveRole | null;
};

export const getAppContext = cache(async (): Promise<AppContext> => {
  const user = await requireUser();
  const brands = await loadBrandAccess(user);
  // Last-used brand (ORG-04); with no preference yet, people with several brands start on "All brands".
  const picked = (await cookies()).get(BRAND_COOKIE)?.value ?? user.lastBrandId ?? (brands.length === 1 ? brands[0].id : ALL_BRANDS);
  const brand = picked === ALL_BRANDS ? null : (brands.find((b) => b.id === picked) ?? brands[0] ?? null);
  const scopeIds = brand ? [brand.id] : brands.map((b) => b.id);
  const topRole = brands.reduce<EffectiveRole | null>((top, b) => (!top || ROLE_RANK[b.role] > ROLE_RANK[top] ? b.role : top), user.isSuperAdmin ? "SUPER_ADMIN" : null);
  return { user, brands, brand, scopeIds, topRole };
});

export class AccessError extends Error {
  constructor(message = "You don't have permission to do that.") {
    super(message);
  }
}

/** Throws unless the user holds `perm` on `brandId`. Returns that brand. */
export async function requireBrand(brandId: string, perm: Permission): Promise<BrandAccess> {
  const { brands } = await getAppContext();
  const brand = brands.find((b) => b.id === brandId);
  if (!brand) throw new AccessError("That brand doesn't exist or you don't have access to it.");
  if (!can(brand.role, perm)) throw new AccessError();
  return brand;
}

/** Brand ids in the current scope where the user holds `perm`. */
export function idsWith(ctx: AppContext, perm: Permission): string[] {
  return ctx.brands.filter((b) => ctx.scopeIds.includes(b.id) && can(b.role, perm)).map((b) => b.id);
}

export function roleOn(ctx: AppContext, brandId: string): EffectiveRole | null {
  return ctx.brands.find((b) => b.id === brandId)?.role ?? null;
}
