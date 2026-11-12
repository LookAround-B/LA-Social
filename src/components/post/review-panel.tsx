"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, LoaderCircle, Undo2 } from "lucide-react";
import { approvePost, rejectPost } from "@/actions/posts";
import { toast } from "@/lib/toast";

/** Approve, or reject with a mandatory comment (APR-03). */
export function ReviewPanel({ postId, selfApprovalBlocked, compact = false }: { postId: string; selfApprovalBlocked: boolean; compact?: boolean }) {
  const router = useRouter();
  const [comment, setComment] = useState("");
  const [mode, setMode] = useState<"idle" | "reject">("idle");
  const [pending, start] = useTransition();

  const run = (fn: () => ReturnType<typeof approvePost>) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast(r.error, false);
      else {
        toast(r.message ?? "Done.");
        setComment("");
        setMode("idle");
        router.refresh();
      }
    });

  if (selfApprovalBlocked) {
    return <p className="text-[12.5px] text-ink-2">You created this post, so someone else needs to approve it.</p>;
  }

  return (
    <div className={compact ? "space-y-2" : "space-y-3"}>
      {mode === "reject" && (
        <textarea
          autoFocus
          className="textarea min-h-[80px]"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="What should change? The creator sees this."
        />
      )}
      <div className="flex flex-wrap gap-2">
        {mode === "idle" ? (
          <>
            <button className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(() => approvePost(postId))}>
              {pending ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />} Approve
            </button>
            <button className="btn btn-outline btn-sm" disabled={pending} onClick={() => setMode("reject")}>
              <Undo2 size={14} /> Request changes
            </button>
          </>
        ) : (
          <>
            <button className="btn btn-danger btn-sm" disabled={pending || !comment.trim()} onClick={() => run(() => rejectPost(postId, comment))}>
              {pending && <LoaderCircle size={14} className="animate-spin" />} Send back
            </button>
            <button className="btn btn-ghost btn-sm" disabled={pending} onClick={() => setMode("idle")}>
              Cancel
            </button>
          </>
        )}
      </div>
    </div>
  );
}
