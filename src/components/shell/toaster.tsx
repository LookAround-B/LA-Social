"use client";

import { useEffect } from "react";
import { useToast } from "@astryxdesign/core/Toast";

/** Bridges the app's toast() event (callable outside React) to Astryx toasts. */
export function Toaster() {
  const showToast = useToast();
  useEffect(() => {
    const onToast = (e: Event) => {
      const { text, ok } = (e as CustomEvent<{ text: string; ok: boolean }>).detail;
      showToast({ body: text, type: ok ? "info" : "error", isAutoHide: true, autoHideDuration: ok ? 5000 : 9000 });
    };
    window.addEventListener("app:toast", onToast);
    return () => window.removeEventListener("app:toast", onToast);
  }, [showToast]);
  return null;
}
