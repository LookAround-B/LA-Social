import type { AccountStatus, PostStatus, VariantStatus } from "@prisma/client";

// Status labels and colours, shared by every list, card and calendar chip.
// Palette follows the GLA admin console: green = done, blue = approved/in
// flight, amber = waiting, red = needs attention, slate = inactive.

export type Tone = "green" | "blue" | "amber" | "red" | "slate" | "violet";

export const TONES: Record<Tone, { bg: string; ink: string; dot: string }> = {
  green: { bg: "rgba(22,163,74,.12)", ink: "#15803D", dot: "#16A34A" },
  blue: { bg: "rgba(37,99,235,.12)", ink: "#1D4ED8", dot: "#2563EB" },
  amber: { bg: "rgba(217,119,6,.13)", ink: "#B45309", dot: "#D97706" },
  red: { bg: "rgba(220,38,38,.11)", ink: "#B91C1C", dot: "#DC2626" },
  slate: { bg: "rgba(100,116,139,.14)", ink: "#475569", dot: "#64748B" },
  violet: { bg: "rgba(124,58,237,.12)", ink: "#6D28D9", dot: "#7C3AED" },
};

export const POST_STATUS: Record<PostStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: "Draft", tone: "slate" },
  READY_FOR_REVIEW: { label: "Ready for review", tone: "amber" },
  REJECTED: { label: "Rejected", tone: "red" },
  APPROVED: { label: "Approved", tone: "blue" },
  SCHEDULED: { label: "Scheduled", tone: "violet" },
  COMPLETED: { label: "Completed", tone: "green" },
};

export const VARIANT_STATUS: Record<VariantStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: "Not scheduled", tone: "slate" },
  SCHEDULED: { label: "Scheduled", tone: "violet" },
  PAUSED: { label: "Paused", tone: "amber" },
  QUEUED: { label: "Queued", tone: "blue" },
  PUBLISHING: { label: "Publishing", tone: "blue" },
  SUBMITTED: { label: "Processing on platform", tone: "blue" },
  PUBLISHED: { label: "Published", tone: "green" },
  AWAITING_RETRY: { label: "Awaiting retry", tone: "amber" },
  FAILED: { label: "Failed", tone: "red" },
  CANCELLED: { label: "Cancelled", tone: "slate" },
};

export const ACCOUNT_STATUS: Record<AccountStatus, { label: string; tone: Tone }> = {
  CONNECTED: { label: "Connected", tone: "green" },
  NEEDS_RECONNECTION: { label: "Needs reconnection", tone: "red" },
  DISCONNECTED: { label: "Disconnected", tone: "slate" },
};

/** What a post looks like from the outside: its editorial status, or for a completed post the publishing outcome. */
export function postDisplayStatus(post: { status: PostStatus }, variants: { status: VariantStatus }[]): { label: string; tone: Tone } {
  if (post.status === "COMPLETED") {
    const published = variants.filter((v) => v.status === "PUBLISHED").length;
    if (published === variants.length) return { label: "Published", tone: "green" };
    if (published > 0) return { label: "Partially published", tone: "amber" };
    return { label: "Failed", tone: "red" };
  }
  if (post.status === "SCHEDULED") {
    if (variants.some((v) => v.status === "FAILED" || v.status === "PAUSED")) return { label: "Needs attention", tone: "red" };
    if (variants.some((v) => ["QUEUED", "PUBLISHING", "SUBMITTED", "AWAITING_RETRY"].includes(v.status))) return { label: "Publishing", tone: "blue" };
  }
  return POST_STATUS[post.status];
}
