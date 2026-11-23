import { PlatformError, call, readJson, retryAfter } from "./http";
import { inSeconds, type Connection, type Provider, type Refreshed } from "./types";

// Google sign-in and the YouTube Data API v3.

export const YOUTUBE = "https://www.googleapis.com/youtube/v3";
export const YOUTUBE_UPLOAD = "https://www.googleapis.com/upload/youtube/v3";

const PREFIX = "https://www.googleapis.com/auth/";
const SCOPES = ["youtube.upload", "youtube.readonly"];

const clientId = () => process.env.GOOGLE_CLIENT_ID ?? "";
const clientSecret = () => process.env.GOOGLE_CLIENT_SECRET ?? "";

export function googleError(status: number, body: Record<string, unknown>, retryAfterSec?: number): PlatformError {
  const e = (typeof body.error === "object" && body.error ? body.error : {}) as { message?: string; errors?: { reason?: string }[] };
  const reason = e.errors?.[0]?.reason ?? "";
  const message = (e.message ?? String(body.error_description ?? `YouTube returned HTTP ${status}.`)).replace(/<[^>]+>/g, "");
  const raw = { status, reason, message };
  if (/quotaExceeded|dailyLimitExceeded|uploadLimitExceeded/.test(reason)) return new PlatformError("RATE_LIMITED", message, 3600, raw);
  if (/rateLimitExceeded/i.test(reason) || status === 429) return new PlatformError("RATE_LIMITED", message, retryAfterSec, raw);
  if (status === 401 || /authError|insufficientPermissions|youtubeSignupRequired/.test(reason)) return new PlatformError("AUTH", message, undefined, raw);
  if (status >= 500) return new PlatformError("TRANSIENT", message, retryAfterSec, raw);
  if (status >= 400) return new PlatformError("VALIDATION", message, undefined, raw);
  return new PlatformError("UNKNOWN", message, undefined, raw);
}

export async function youtubeGet(path: string, params: Record<string, string>, token: string): Promise<Record<string, unknown>> {
  const res = await call(`${YOUTUBE}/${path}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` } });
  const body = await readJson(res);
  if (!res.ok) throw googleError(res.status, body, retryAfter(res));
  return body;
}

async function tokenRequest(params: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await call("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...params }) });
  const body = await readJson(res);
  if (res.status >= 500) throw googleError(res.status, body);
  if (!res.ok) throw new PlatformError("AUTH", "Google says this sign-in is no longer valid.", undefined, { status: res.status, error: body.error });
  return body;
}

export const googleProvider: Provider = {
  id: "google",
  label: "YouTube",
  configured: () => !!(clientId() && clientSecret()),
  authUrl({ redirectUri, state }) {
    const qs = new URLSearchParams({
      client_id: clientId(),
      redirect_uri: redirectUri,
      response_type: "code",
      scope: SCOPES.map((s) => PREFIX + s).join(" "),
      access_type: "offline",
      // Google only hands out a refresh token with fresh consent; select_account lets people pick the right channel.
      prompt: "consent select_account",
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${qs}`;
  },
  async complete({ code, redirectUri }): Promise<Connection> {
    const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
    const granted = String(t.scope ?? "")
      .split(" ")
      .map((s) => s.replace(PREFIX, ""))
      .filter((s) => s.startsWith("youtube"));
    const declined = SCOPES.filter((s) => !granted.includes(s));
    if (declined.length) throw new PlatformError("AUTH", "Tick every permission on Google's consent page — publishing needs both of them.");
    if (!t.refresh_token) throw new PlatformError("AUTH", "Google didn't return a lasting sign-in. Try connecting again.");
    const token = String(t.access_token);
    type Channel = { id: string; snippet: { title: string; customUrl?: string; thumbnails?: { default?: { url: string } } } };
    const channels = ((await youtubeGet("channels", { part: "snippet", mine: "true" }, token)).items ?? []) as Channel[];
    return {
      targets: channels.map((c) => ({
        platform: "YOUTUBE",
        externalId: c.id,
        displayName: c.snippet.title,
        handle: c.snippet.customUrl ?? null,
        avatarUrl: c.snippet.thumbnails?.default?.url ?? null,
        accessToken: token,
        refreshToken: String(t.refresh_token),
        accessExpiresAt: inSeconds(t.expires_in)?.toISOString() ?? null,
        // Present for time-limited grants, such as apps left in Testing mode.
        connectionExpiresAt: inSeconds(t.refresh_token_expires_in)?.toISOString() ?? null,
      })),
      scopes: granted,
      declined,
      authorisedBy: null,
      notes: [],
    };
  },
  async refresh(refreshToken): Promise<Refreshed> {
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
    return { accessToken: String(t.access_token), refreshToken, accessExpiresAt: inSeconds(t.expires_in), connectionExpiresAt: null };
  },
};
