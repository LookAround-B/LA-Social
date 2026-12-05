import { AppIcon } from "@/components/app-icon";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { db } from "@/lib/db";
import { getAppContext } from "@/lib/access";
import { timeAgo } from "@/lib/time";
import { EmptyState, PageHeader } from "@/components/ui";
import { NotificationList } from "@/components/notification-list";
import { markAllRead } from "@/actions/notifications";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const ctx = await getAppContext();
  const items = await db.notification.findMany({ where: { userId: ctx.user.id }, orderBy: { createdAt: "desc" }, take: 100 });
  const unread = items.filter((n) => !n.readAt).length;

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={unread ? `${unread} unread` : "You're all caught up."}
        actions={
          unread > 0 && (
            <form action={markAllRead}>
              <Button type="submit" label="Mark all as read" />
            </form>
          )
        }
      />
      <Card padding={0}>
        {items.length === 0 ? (
          <EmptyState icon={<AppIcon name="Bell" size="lg" />} title="No notifications yet" body="You'll hear about approvals, failed posts and accounts that need reconnecting here." />
        ) : (
          <NotificationList items={items.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, when: timeAgo(n.createdAt), unread: !n.readAt }))} />
        )}
      </Card>
    </>
  );
}
