"use client";

import { CheckCircle2, X } from "lucide-react";
import type { UploadItem } from "./use-uploader";

export function UploadList({ items, onDismiss }: { items: UploadItem[]; onDismiss: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <div className="space-y-2">
      {items.map((i) => (
        <div key={i.id} className="flex items-center gap-3 rounded-[12px] border border-line bg-surface px-3 py-2 text-[12.5px]">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate font-medium">{i.name}</span>
              {i.done && <CheckCircle2 size={14} className="text-success" />}
            </div>
            {i.error ? (
              <div className="text-[12px] text-danger">{i.error}</div>
            ) : (
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line-soft">
                <div className="h-full rounded-full bg-gradient-brand transition-all" style={{ width: `${i.progress}%` }} />
              </div>
            )}
          </div>
          {(i.error || i.done) && (
            <button onClick={() => onDismiss(i.id)} className="text-muted hover:text-ink" aria-label="Dismiss">
              <X size={14} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
