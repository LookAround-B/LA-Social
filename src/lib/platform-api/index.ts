import type { Platform } from "@prisma/client";
import { googleProvider } from "./google";
import { linkedinProvider } from "./linkedin";
import { metaProvider } from "./meta";
import type { Provider, ProviderId } from "./types";

export const PROVIDERS: Record<ProviderId, Provider> = { meta: metaProvider, linkedin: linkedinProvider, google: googleProvider };

export const PROVIDER_FOR: Record<Platform, ProviderId> = { INSTAGRAM: "meta", FACEBOOK: "meta", LINKEDIN: "linkedin", YOUTUBE: "google" };

export function isProvider(v: string): v is ProviderId {
  return Object.hasOwn(PROVIDERS, v);
}

/** Where people reach the app. OAuth redirect addresses are built from this, so it must match what's registered. */
export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3010";
}

export function redirectUri(provider: ProviderId): string {
  return `${appUrl()}/api/oauth/${provider}/callback`;
}
