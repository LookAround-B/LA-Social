import { redirect } from "next/navigation";
import { VStack } from "@astryxdesign/core/VStack";
import { db } from "@/lib/db";
import { ROLE_RANK, can, getAppContext } from "@/lib/access";
import { timeAgo } from "@/lib/time";
import { Notice, PageHeader } from "@/components/ui";
import { UsersAdmin, type ScopeOption, type UserRow } from "@/components/settings/users-admin";

export const metadata = { title: "Users & roles" };

export default async function UsersPage() {
  const ctx = await getAppContext();
  if (!can(ctx.topRole, "user.manage")) redirect("/");

  const orgAdminOf = ctx.user.isSuperAdmin
    ? (await db.organisation.findMany({ where: { status: "ACTIVE" }, select: { id: true } })).map((o) => o.id)
    : (await db.membership.findMany({ where: { userId: ctx.user.id, brandId: null, role: "ADMIN" } })).map((m) => m.orgId);
  const adminBrands = ctx.brands.filter((b) => can(b.role, "user.manage"));

  // People with any access to something this admin manages.
  const users = await db.user.findMany({
    where: ctx.user.isSuperAdmin ? {} : { memberships: { some: { OR: [{ orgId: { in: orgAdminOf } }, { brandId: { in: adminBrands.map((b) => b.id) } }] } } },
    include: { memberships: { include: { org: true, brand: true } } },
    orderBy: [{ status: "asc" }, { name: "asc" }],
  });

  const canEditMembership = (m: { orgId: string; brandId: string | null; role: keyof typeof ROLE_RANK }) => {
    if (ctx.user.isSuperAdmin || orgAdminOf.includes(m.orgId)) return true;
    const b = adminBrands.find((x) => x.id === m.brandId);
    return !!b && ROLE_RANK[m.role] <= ROLE_RANK[b.role];
  };

  const rows: UserRow[] = users.map((u) => {
    const memberships = u.memberships.map((m) => ({
      id: m.id,
      role: m.role,
      scopeLabel: m.brand ? m.brand.name : `all of ${m.org.name}`,
      editable: u.id !== ctx.user.id && canEditMembership(m),
    }));
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      status: u.status,
      isSuperAdmin: u.isSuperAdmin,
      lastLogin: u.lastLoginAt ? timeAgo(u.lastLoginAt) : null,
      isSelf: u.id === ctx.user.id,
      manageable: u.id !== ctx.user.id && (ctx.user.isSuperAdmin || (!u.isSuperAdmin && u.memberships.every((m) => canEditMembership(m)))),
      memberships,
    };
  });

  const orgs = await db.organisation.findMany({ where: { id: { in: orgAdminOf } }, orderBy: { name: "asc" } });
  const scopes: ScopeOption[] = [
    ...orgs.map((o) => ({ orgId: o.id, brandId: null, label: `All brands in ${o.name}` })),
    ...adminBrands.map((b) => ({ orgId: b.orgId, brandId: b.id, label: b.name })),
  ];

  return (
    <VStack gap={6}>
      <PageHeader title="Users & roles" subtitle="Who can see and do what. Roles can be given for a whole organisation or a single brand." />
      <Notice title="Roles">
          <strong>Admin</strong> approves posts and manages accounts, brands and people · <strong>Content Manager</strong> creates, edits and schedules posts and media · <strong>Viewer</strong> sees everything, changes nothing. Changing someone&apos;s role signs them out so the new permissions apply immediately.
      </Notice>
      <UsersAdmin users={rows} scopes={scopes} />
    </VStack>
  );
}
