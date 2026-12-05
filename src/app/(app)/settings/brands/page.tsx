import { redirect } from "next/navigation";
import { VStack } from "@astryxdesign/core/VStack";
import { db } from "@/lib/db";
import { can, getAppContext } from "@/lib/access";
import { PageHeader } from "@/components/ui";
import { BrandsAdmin, type OrgRow } from "@/components/settings/brands-admin";

export const metadata = { title: "Brands" };

export default async function BrandsPage() {
  const ctx = await getAppContext();
  if (!can(ctx.topRole, "brand.manage")) redirect("/");

  const orgAdminOf = new Set(
    ctx.user.isSuperAdmin
      ? (await db.organisation.findMany({ select: { id: true } })).map((o) => o.id)
      : (await db.membership.findMany({ where: { userId: ctx.user.id, brandId: null, role: "ADMIN" } })).map((m) => m.orgId),
  );
  const visibleOrgIds = new Set([...orgAdminOf, ...ctx.brands.map((b) => b.orgId)]);
  const orgs = await db.organisation.findMany({
    where: { id: { in: [...visibleOrgIds] } },
    include: {
      brands: {
        where: ctx.user.isSuperAdmin ? {} : { status: "ACTIVE" },
        include: { _count: { select: { accounts: { where: { status: { not: "DISCONNECTED" } } }, posts: true } } },
        orderBy: { name: "asc" },
      },
    },
    orderBy: { name: "asc" },
  });

  const rows: OrgRow[] = orgs.map((o) => ({
    id: o.id,
    name: o.name,
    description: o.description,
    canAddBrand: orgAdminOf.has(o.id),
    brands: o.brands
      .filter((b) => orgAdminOf.has(o.id) || ctx.brands.some((x) => x.id === b.id))
      .map((b) => {
        const access = ctx.brands.find((x) => x.id === b.id);
        return {
          id: b.id,
          name: b.name,
          status: b.status,
          approvalRequired: b.approvalRequired,
          accounts: b._count.accounts,
          posts: b._count.posts,
          canEdit: b.status === "ACTIVE" && can(access?.role, "brand.manage"),
          canArchive: orgAdminOf.has(o.id),
          form: {
            name: b.name,
            description: b.description ?? "",
            color: b.color,
            timezone: b.timezone,
            approvalRequired: b.approvalRequired,
            allowSelfApproval: b.allowSelfApproval,
            defaultHashtags: b.defaultHashtags.join(" "),
            guidelines: b.guidelines ?? "",
          },
        };
      }),
  }));

  return (
    <VStack gap={6}>
      <PageHeader title="Brands" subtitle="Organisations and their brands. Every post, asset, account and report belongs to exactly one brand." />
      <BrandsAdmin orgs={rows} isSuperAdmin={ctx.user.isSuperAdmin} />
    </VStack>
  );
}
