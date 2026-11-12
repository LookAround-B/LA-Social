"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import type { ToastMsg } from "@/lib/toast";
import { cn } from "@/components/ui";

let seq = 0;

export function Toaster() {
  const [items, setItems] = useState<ToastMsg[]>([]);

  useEffect(() => {
    const onToast = (e: Event) => {
      const { text, ok } = (e as CustomEvent<{ text: string; ok: boolean }>).detail;
      const id = ++seq;
      setItems((list) => [...list.slice(-2), { id, text, ok }]);
      setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), ok ? 5000 : 9000);
    };
    window.addEventListener("app:toast", onToast);
    return () => window.removeEventListener("app:toast", onToast);
  }, []);

  if (!items.length) return null;
  return (
    <div className="pointer-events-none fixed left-1/2 top-4 z-[300] flex w-[min(560px,calc(100vw-32px))] -translate-x-1/2 flex-col gap-2">
      {items.map((t) => (
        <div
          key={t.id}
          role="status"
          className={cn(
            "view-enter pointer-events-auto flex items-start gap-3 rounded-[14px] border px-4 py-3 text-[13px] shadow-[0_20px_44px_rgba(20,25,55,.18)]",
            t.ok ? "border-[#D9F2E3] bg-[#F0FBF4] text-[#15803D] dark:border-green-900 dark:bg-[#0f2418] dark:text-green-300" : "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-[#2a1215] dark:text-red-200",
          )}
        >
          {t.ok ? <CheckCircle2 size={17} className="mt-px shrink-0" /> : <AlertCircle size={17} className="mt-px shrink-0" />}
          <span className="flex-1">{t.text}</span>
          <button onClick={() => setItems((list) => list.filter((x) => x.id !== t.id))} aria-label="Dismiss">
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
