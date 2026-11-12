import { Bell, CheckCircle2, CircleAlert, FilePen, PlugZap, Send, Undo2 } from "lucide-react";
import { db } from "@/lib/db";
import { getAppContext } from "@/lib/access";
import { timeAgo } from "@/lib/time";
import { EmptyState, PageHeader, cn } from "@/components/ui";
import { markAllRead, openNotification } from "@/actions/notifications";

export const metadata = { title: "Notifications" };

const META: Record<string, { icon: React.ReactNode; bg: string; ink: string }> = {
  "post.published": { icon: <Send size={16} />, bg: "rgba(22,163,74,.1)", ink: "#16A34A" },
  "post.failed": { icon: <CircleAlert size={16} />, bg: "rgba(220,38,38,.1)", ink: "#DC2626" },
  "approval.requested": { icon: <FilePen size={16} />, bg: "rgba(217,119,6,.12)", ink: "#D97706" },
  "approval.approved": { icon: <CheckCircle2 size={16} />, bg: "rgba(37,99,235,.1)", ink: "#2563EB" },
  "approval.rejected": { icon: <Undo2 size={16} />, bg: "rgba(220,38,38,.1)", ink: "#DC2626" },
  "account.reconnect": { icon: <PlugZap size={16} />, bg: "rgba(220,38,38,.1)", ink: "#DC2626" },
};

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
              <button className="btn btn-outline">Mark all as read</button>
            </form>
          )
        }
      />
      <div className="card overflow-hidden">
        {items.length === 0 ? (
          <EmptyState icon={<Bell size={22} />} title="No notifications yet" body="You'll hear about approvals, failed posts and accounts that need reconnecting here." />
        ) : (
          items.map((n) => {
            const m = META[n.type] ?? { icon: <Bell size={16} />, bg: "rgba(100,116,139,.12)", ink: "#64748B" };
            return (
              <form key={n.id} action={openNotification.bind(null, n.id)}>
                <button className={cn("list-row flex w-full items-start gap-3.5 px-6 py-3.5 text-left", !n.readAt && "bg-primary-soft/50")}>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]" style={{ background: m.bg, color: m.ink }}>
                    {m.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-[13.5px]", !n.readAt && "font-semibold")}>{n.title}</span>
                    {n.body && <span className="mt-0.5 block text-[12.5px] text-ink-2">{n.body}</span>}
                    <span className="mt-0.5 block text-[11.5px] text-muted">{timeAgo(n.createdAt)}</span>
                  </span>
                  {!n.readAt && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                </button>
              </form>
            );
          })
        )}
      </div>
    </>
  );
}
