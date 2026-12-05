"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Undo2 } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { VStack } from "@astryxdesign/core/VStack";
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
    return <Text type="supporting">You created this post, so someone else needs to approve it.</Text>;
  }

  return (
    <VStack gap={compact ? 2 : 3}>
      {mode === "reject" && (
        <TextArea label="What should change?" isLabelHidden hasAutoFocus rows={3} value={comment} onChange={setComment} placeholder="What should change? The creator sees this." />
      )}
      <HStack gap={2} wrap="wrap">
        {mode === "idle" ? (
          <>
            <Button size="sm" variant="primary" label="Approve" icon={<Icon icon={Check} size="sm" />} isLoading={pending} onClick={() => run(() => approvePost(postId))} />
            <Button size="sm" label="Request changes" icon={<Icon icon={Undo2} size="sm" />} isDisabled={pending} onClick={() => setMode("reject")} />
          </>
        ) : (
          <>
            <Button size="sm" variant="destructive" label="Send back" isLoading={pending} isDisabled={!comment.trim()} onClick={() => run(() => rejectPost(postId, comment))} />
            <Button size="sm" variant="ghost" label="Cancel" isDisabled={pending} onClick={() => setMode("idle")} />
          </>
        )}
      </HStack>
    </VStack>
  );
}
