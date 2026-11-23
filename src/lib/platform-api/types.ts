import type { Platform } from "@prisma/client";

export type ProviderId = "meta" | "linkedin" | "google";

/** One Page, Instagram account, company page or channel the person can publish to. */
export type Target = {
  platform: Platform;
  externalId: string;
  displayName: string;
  handle: string | null;
  avatarUrl: string | null;
  accessToken: string;
  refreshToken: string | null;
  /** When the access token lapses, if it does. */
  accessExpiresAt: string | null;
  /** When the connection as a whole needs a person to sign in again, if known. */
  connectionExpiresAt: string | null;
};

export type Connection = {
  targets: Target[];
  scopes: string[];
  declined: string[];
  authorisedBy: string | null;
  /** Things worth telling the admin, e.g. Pages skipped for lack of a role. */
  notes: string[];
};

export type Refreshed = { accessToken: string; refreshToken: string | null; accessExpiresAt: Date | null; connectionExpiresAt: Date | null };

export interface Provider {
  id: ProviderId;
  label: string;
  configured(): boolean;
  authUrl(o: { redirectUri: string; state: string }): string;
  complete(o: { code: string; redirectUri: string }): Promise<Connection>;
  refresh?(refreshToken: string): Promise<Refreshed>;
}

export const inSeconds = (s: unknown): Date | null => (Number(s) > 0 ? new Date(Date.now() + Number(s) * 1000) : null);
