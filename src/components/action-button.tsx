"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Button } from "@astryxdesign/core/Button";
import { toast } from "@/lib/toast";

type Result = { ok: true; message?: string; data?: { id?: string } | unknown } | { ok: false; error: string };

/** Runs a server action, confirms first if asked, toasts the outcome, then refreshes or navigates. */
export function ActionButton({
  action,
  label,
  icon,
  variant = "secondary",
  size,
  confirm,
  then,
  title,
  disabled,
}: {
  action: () => Promise<Result>;
  label: string;
  icon?: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "destructive";
  size?: "sm" | "md";
  confirm?: string;
  /** "refresh" (default), a path, or "result" to open /posts/<data.id>. */
  then?: "refresh" | "result" | string;
  title?: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState(false);

  const run = () =>
    start(async () => {
      setAsking(false);
      const r = await action();
      if (!r.ok) {
        toast(r.error, false);
        return;
      }
      if (r.message) toast(r.message);
      const id = (r.data as { id?: string } | undefined)?.id;
      if (then === "result" && id) router.push(`/posts/${id}`);
      else if (then && then !== "refresh" && then !== "result") router.push(then);
      else router.refresh();
    });

  return (
    <>
      <Button
        label={label}
        icon={icon}
        variant={variant}
        size={size}
        tooltip={title}
        isLoading={pending}
        isDisabled={disabled}
        onClick={() => (confirm ? setAsking(true) : run())}
      />
      {confirm && (
        <AlertDialog
          isOpen={asking}
          onOpenChange={setAsking}
          title={`${label}?`}
          description={confirm}
          actionLabel={label}
          actionVariant={variant === "destructive" ? "destructive" : "primary"}
          isActionLoading={pending}
          onAction={run}
        />
      )}
    </>
  );
}
