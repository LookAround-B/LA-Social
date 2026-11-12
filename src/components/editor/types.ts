import type { AccountStatus, ContentType, Platform, PostStatus, VariantStatus } from "@prisma/client";
import type { LibraryAsset } from "@/actions/media";

export type EditorAccount = {
  id: string;
  platform: Platform;
  displayName: string;
  handle: string | null;
  status: AccountStatus;
  isSimulated: boolean;
};

export type EditorBrand = {
  id: string;
  name: string;
  color: string;
  timezone: string;
  tzLabel: string;
  approvalRequired: boolean;
  guidelines: string | null;
  defaultHashtags: string[];
  accounts: EditorAccount[];
  campaigns: string[];
};

export type EditorVariant = {
  accountId: string;
  format: string;
  caption: string | null;
  title: string | null;
  description: string | null;
  tags: string[];
  visibility: "public" | "unlisted" | "private" | null;
  madeForKids: boolean | null;
  publishAt: string | null;
  status: VariantStatus | null;
};

export type EditorPost = {
  id: string | null;
  version: number | null;
  brandId: string;
  title: string;
  contentType: ContentType;
  baseCaption: string;
  linkUrl: string;
  campaign: string;
  notes: string;
  media: LibraryAsset[];
  thumbnail: LibraryAsset | null;
  scheduledAt: string | null;
  status: PostStatus | null;
  variants: EditorVariant[];
};
