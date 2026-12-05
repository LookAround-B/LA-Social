import { cookies } from "next/headers";
import { Center } from "@astryxdesign/core/Center";
import { VStack } from "@astryxdesign/core/VStack";
import { AppShell } from "@/components/shell/app-shell";
import { ROLE_LABEL, can, getAppContext, idsWith } from "@/lib/access";
import { db } from "@/lib/db";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getAppContext();
  const approverBrandIds = idsWith(ctx, "post.approve");
  const [unread, pendingApprovals] = await Promise.all([
    db.notification.count({ where: { userId: ctx.user.id, readAt: null } }),
    approverBrandIds.length ? db.post.count({ where: { brandId: { in: approverBrandIds }, status: "READY_FOR_REVIEW" } }) : 0,
  ]);
  const theme = (await cookies()).get("las_theme")?.value === "dark" ? "dark" : "light";

  return (
    <AppShell
      user={{ name: ctx.user.name, email: ctx.user.email, roleLabel: ctx.topRole ? ROLE_LABEL[ctx.topRole] : "No access yet" }}
      brands={ctx.brands.map((b) => ({ id: b.id, name: b.name, color: b.color, org: b.org.name, role: ROLE_LABEL[b.role] }))}
      currentBrandId={ctx.brand?.id ?? null}
      theme={theme}
      unread={unread}
      pendingApprovals={pendingApprovals}
      canCreate={ctx.brands.some((b) => can(b.role, "post.edit"))}
      canAdmin={can(ctx.topRole, "brand.manage")}
      isSuperAdmin={ctx.user.isSuperAdmin}
    >
      <Center axis="horizontal">
        <VStack width="100%" maxWidth={1280}>
          {children}
        </VStack>
      </Center>
    </AppShell>
  );
}
