import type { Prisma } from "@prisma/client";
import { db } from "./db";

// Append-only audit trail (ADM-01). Nothing in the app updates or deletes
// AuditEvent rows.

export type AuditInput = {
  actorId: string | null;
  action: string;
  brandId?: string | null;
  orgId?: string | null;
  targetType?: string;
  targetId?: string;
  metadata?: Prisma.InputJsonValue;
};

export async function audit(e: AuditInput) {
  await db.auditEvent.create({
    data: {
      actorId: e.actorId,
      action: e.action,
      brandId: e.brandId ?? null,
      orgId: e.orgId ?? null,
      targetType: e.targetType,
      targetId: e.targetId,
      metadata: e.metadata,
    },
  });
}

export const AUDIT_LABELS: Record<string, string> = {
  "auth.sign_in": "Signed in",
  "auth.sign_in_failed": "Failed sign-in",
  "auth.sign_out": "Signed out",
  "org.create": "Created organisation",
  "org.update": "Updated organisation",
  "brand.create": "Created brand",
  "brand.update": "Updated brand",
  "brand.archive": "Archived brand",
  "user.invite": "Invited user",
  "user.role": "Changed role",
  "user.deactivate": "Deactivated user",
  "user.reactivate": "Reactivated user",
  "user.reset_password": "Reset password",
  "account.connect": "Connected account",
  "account.disconnect": "Disconnected account",
  "account.reconnect": "Reconnected account",
  "account.expired": "Account needs reconnection",
  "account.data_deletion": "Deleted data at the owner's request",
  "media.upload": "Uploaded media",
  "media.delete": "Deleted media",
  "post.create": "Created post",
  "post.update": "Edited post",
  "post.delete": "Deleted post",
  "post.submit": "Submitted for review",
  "post.approve": "Approved post",
  "post.reject": "Rejected post",
  "post.schedule": "Scheduled post",
  "post.unschedule": "Unscheduled post",
  "post.reschedule": "Rescheduled post",
  "post.duplicate": "Duplicated post",
  "variant.publish": "Published",
  "variant.fail": "Publish failed",
  "variant.retry": "Retried publish",
  "variant.cancel": "Cancelled variant",
  "publisher.run": "Ran publisher",
  "audit.export": "Exported audit log",
};
