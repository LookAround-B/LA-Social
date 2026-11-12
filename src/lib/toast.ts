"use client";

export type ToastMsg = { id: number; ok: boolean; text: string };

/** Shows a message in the top-centre toaster (rendered once by the app shell, so it survives navigation). */
export function toast(text: string, ok = true) {
  window.dispatchEvent(new CustomEvent("app:toast", { detail: { text, ok } }));
}
