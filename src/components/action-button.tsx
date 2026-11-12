"use client";

import { useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "@/components/ui";

type Result = { ok: true; message?: string; data?: { id?: string } | unknown } | { ok: false; error: string };

/** Runs a server action, confirms first if asked, toasts the outcome, then refreshes or navigates. */
export function ActionButton({
  action,
  children,
  className = "btn btn-outline",
  confirm,
  then,
  title,
  disabled,
}: {
  action: () => Promise<Result>;
  children: ReactNode;
  className?: string;
  confirm?: string;
  /** "refresh" (default), a path, or "result" to open /posts/<data.id>. */
  then?: "refresh" | "result" | string;
  title?: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      title={title}
      disabled={pending || disabled}
      className={cn(className)}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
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
      }}
    >
      {pending && <LoaderCircle size={14} className="animate-spin" />}
      {children}
    </button>
  );
}
