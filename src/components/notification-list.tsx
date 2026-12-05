"use client";

import { useTransition } from "react";
import { Bell, CheckCircle2, CircleAlert, FilePen, PlugZap, Send, Undo2 } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { openNotification } from "@/actions/notifications";
import { Card } from "@astryxdesign/core/Card";

const META: Record<string, { icon: React.ReactNode; tone: "green" | "red" | "orange" | "blue" | "gray" }> = {
  "post.published": { icon: <Icon icon={Send} size="sm" />, tone: "green" },
  "post.failed": { icon: <Icon icon={CircleAlert} size="sm" />, tone: "red" },
  "approval.requested": { icon: <Icon icon={FilePen} size="sm" />, tone: "orange" },
  "approval.approved": { icon: <Icon icon={CheckCircle2} size="sm" />, tone: "blue" },
  "approval.rejected": { icon: <Icon icon={Undo2} size="sm" />, tone: "red" },
  "account.reconnect": { icon: <Icon icon={PlugZap} size="sm" />, tone: "red" },
};

export type NotificationRow = { id: string; type: string; title: string; body: string | null; when: string; unread: boolean };

export function NotificationList({ items }: { items: NotificationRow[] }) {
  const [, start] = useTransition();
  return (
    <List hasDividers>
      {items.map((n) => {
        const m = META[n.type] ?? { icon: <Icon icon={Bell} size="sm" />, tone: "gray" };
        return (
          <ListItem
            key={n.id}
            align="start"
            isSelected={n.unread}
            onClick={() => start(() => openNotification(n.id))}
            startContent={
              <Card variant={m.tone} padding={2}>
                {m.icon}
              </Card>
            }
            label={<Text weight={n.unread ? "semibold" : "normal"}>{n.title}</Text>}
            description={
              <>
                {n.body && <Text type="supporting" display="block">{n.body}</Text>}
                <Text type="supporting" display="block">{n.when}</Text>
              </>
            }
            endContent={n.unread && <StatusDot variant="accent" label="Unread" />}
          />
        );
      })}
    </List>
  );
}
