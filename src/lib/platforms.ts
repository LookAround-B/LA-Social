import type { ContentType, Platform } from "@prisma/client";

// Capability matrix per platform (PRD §6.1, §6.2). The editor reads this to
// adapt its fields and validation; the publisher reads it to build payloads.
//
// Every limit here is a planning value from the PRD and public platform docs.
// They MUST be re-checked against current official documentation during the
// Phase 0 feasibility spike — platforms change these often.

export type FormatDef = {
  id: string;
  label: string;
  /** Media kind the format needs. */
  media: "none" | "image" | "images" | "video";
  minItems?: number;
  maxItems?: number;
  /** Allowed width/height ratio range, inclusive. */
  aspect?: { min: number; max: number; label: string };
  durationSec?: { min: number; max: number };
  /** What the platform's API accepts (checked against the docs, Nov 2026). */
  mimes?: string[];
  maxBytes?: number;
  /** The platform fetches the file itself, so it must be at a public address. */
  publicMedia?: boolean;
};

const MB = 1024 * 1024;
const JPEG = ["image/jpeg"];
const FB_IMAGES = ["image/jpeg", "image/png", "image/gif"];
const LI_IMAGES = ["image/jpeg", "image/png", "image/gif"];
const MP4_MOV = ["video/mp4", "video/quicktime"];

export type PlatformDef = {
  id: Platform;
  label: string;
  short: string;
  color: string;
  accountType: string;
  formats: Partial<Record<ContentType, FormatDef[]>>;
  captionMax: number;
  hashtagMax?: number;
  linksClickable: boolean;
  /** YouTube needs a title and has its own description/tags/visibility. */
  youtubeFields: boolean;
  titleMax?: number;
  descriptionMax?: number;
  tagsMaxChars?: number;
  /** Plain-language notes shown in the editor so nobody is surprised (Principle: honest about platform limits). */
  notes: string[];
};

const IG_FEED_ASPECT = { min: 0.8, max: 1.91, label: "4:5 to 1.91:1" };
const VERTICAL = { min: 0.5, max: 0.6, label: "9:16" };

export const PLATFORMS: Record<Platform, PlatformDef> = {
  INSTAGRAM: {
    id: "INSTAGRAM",
    label: "Instagram",
    short: "IG",
    color: "#E1306C",
    accountType: "Professional (Business or Creator) account",
    formats: {
      IMAGE: [{ id: "FEED", label: "Feed post", media: "image", minItems: 1, maxItems: 1, aspect: IG_FEED_ASPECT, mimes: JPEG, maxBytes: 8 * MB, publicMedia: true }],
      CAROUSEL: [{ id: "CAROUSEL", label: "Carousel", media: "images", minItems: 2, maxItems: 20, aspect: IG_FEED_ASPECT, mimes: JPEG, maxBytes: 8 * MB, publicMedia: true }],
      VIDEO: [{ id: "REEL", label: "Reel", media: "video", minItems: 1, maxItems: 1, aspect: { min: 0.01, max: 10, label: "9:16 recommended" }, durationSec: { min: 3, max: 900 }, mimes: MP4_MOV, maxBytes: 300 * MB }],
    },
    captionMax: 2200,
    hashtagMax: 30,
    linksClickable: false,
    youtubeFields: false,
    notes: [
      "Instagram has no native scheduling through the API — our publisher posts at the due time.",
      "Links in captions are not clickable.",
      "Stories are not in the MVP until the Phase 0 spike confirms API support.",
    ],
  },
  FACEBOOK: {
    id: "FACEBOOK",
    label: "Facebook",
    short: "FB",
    color: "#1877F2",
    accountType: "Facebook Page",
    formats: {
      TEXT: [{ id: "TEXT", label: "Text post", media: "none" }],
      LINK: [{ id: "LINK", label: "Link post", media: "none" }],
      IMAGE: [{ id: "PHOTO", label: "Photo", media: "image", minItems: 1, maxItems: 1, mimes: FB_IMAGES, maxBytes: 10 * MB }],
      CAROUSEL: [{ id: "MULTI_PHOTO", label: "Multi-photo", media: "images", minItems: 2, maxItems: 10, mimes: FB_IMAGES, maxBytes: 10 * MB }],
      VIDEO: [
        { id: "VIDEO", label: "Video", media: "video", minItems: 1, maxItems: 1, mimes: MP4_MOV },
        { id: "REEL", label: "Reel", media: "video", minItems: 1, maxItems: 1, aspect: VERTICAL, durationSec: { min: 3, max: 90 }, mimes: MP4_MOV },
      ],
    },
    captionMax: 63206,
    linksClickable: true,
    youtubeFields: false,
    notes: ["Facebook Reels support through the Pages API is marked 'verify' in the PRD."],
  },
  LINKEDIN: {
    id: "LINKEDIN",
    label: "LinkedIn",
    short: "in",
    color: "#0A66C2",
    accountType: "Company Page",
    formats: {
      TEXT: [{ id: "TEXT", label: "Text post", media: "none" }],
      LINK: [{ id: "ARTICLE", label: "Link post", media: "none" }],
      IMAGE: [{ id: "IMAGE", label: "Image post", media: "image", minItems: 1, maxItems: 1, mimes: LI_IMAGES }],
      CAROUSEL: [{ id: "MULTI_IMAGE", label: "Multi-image", media: "images", minItems: 2, maxItems: 20, mimes: LI_IMAGES }],
      VIDEO: [{ id: "VIDEO", label: "Video", media: "video", minItems: 1, maxItems: 1, durationSec: { min: 3, max: 1800 }, mimes: ["video/mp4"], maxBytes: 500 * MB }],
    },
    captionMax: 3000,
    linksClickable: true,
    youtubeFields: false,
    notes: ["Company pages first. Personal profiles only if API access permits (Open decision 5)."],
  },
  YOUTUBE: {
    id: "YOUTUBE",
    label: "YouTube",
    short: "YT",
    color: "#FF0000",
    accountType: "YouTube channel",
    formats: {
      VIDEO: [
        { id: "VIDEO", label: "Video", media: "video", minItems: 1, maxItems: 1 },
        { id: "SHORT", label: "Short", media: "video", minItems: 1, maxItems: 1, aspect: { min: 0.5, max: 1, label: "vertical or square" }, durationSec: { min: 1, max: 180 } },
      ],
    },
    captionMax: 5000,
    linksClickable: true,
    youtubeFields: true,
    titleMax: 100,
    descriptionMax: 5000,
    tagsMaxChars: 500,
    notes: [
      "Each upload costs a large share of the daily YouTube API quota — stagger big batches.",
      "Videos go out in the People & Blogs category for now.",
    ],
  },
};

export const PLATFORM_ORDER: Platform[] = ["INSTAGRAM", "FACEBOOK", "LINKEDIN", "YOUTUBE"];

export const CONTENT_TYPES: { id: ContentType; label: string; hint: string }[] = [
  { id: "VIDEO", label: "Video", hint: "Reel, Short or long video" },
  { id: "IMAGE", label: "Single image", hint: "One photo or graphic" },
  { id: "CAROUSEL", label: "Carousel", hint: "2 or more images" },
  { id: "TEXT", label: "Text only", hint: "No media" },
  { id: "LINK", label: "Link", hint: "Share a URL" },
];

export function formatsFor(platform: Platform, type: ContentType): FormatDef[] {
  return PLATFORMS[platform].formats[type] ?? [];
}

export function supports(platform: Platform, type: ContentType): boolean {
  return formatsFor(platform, type).length > 0;
}

export function findFormat(platform: Platform, type: ContentType, formatId: string): FormatDef | undefined {
  return formatsFor(platform, type).find((f) => f.id === formatId);
}

export function defaultFormat(platform: Platform, type: ContentType): string {
  return formatsFor(platform, type)[0]?.id ?? "";
}
