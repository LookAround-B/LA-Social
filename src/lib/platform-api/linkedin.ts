import { PlatformError, call, readJson, retryAfter, type CallInit } from "./http";
import { inSeconds, type Connection, type Provider, type Refreshed, type Target } from "./types";

// LinkedIn Community Management API: company pages only (open decision 5).
// LinkedIn retires each version about a year after release — bump this yearly.
const VERSION = "202611";
const REST = "https://api.linkedin.com/rest";

// Asking for a different set invalidates every token already issued to the
// person, so this list is fixed.
const SCOPES = ["w_organization_social", "r_organization_social", "rw_organization_admin"];
const POSTING_ROLES = ["ADMINISTRATOR", "CONTENT_ADMINISTRATOR", "CONTENT_ADMIN"];

const clientId = () => process.env.LINKEDIN_CLIENT_ID ?? "";
const clientSecret = () => process.env.LINKEDIN_CLIENT_SECRET ?? "";

export function linkedinError(status: number, body: Record<string, unknown>, retryAfterSec?: number): PlatformError {
  const message = String(body.message ?? body.error_description ?? body.error ?? `LinkedIn returned HTTP ${status}.`);
  const raw = { status, code: body.code ?? body.serviceErrorCode, message };
  if (status === 401 || status === 403) return new PlatformError("AUTH", message, undefined, raw);
  if (status === 429) return new PlatformError("RATE_LIMITED", message, retryAfterSec, raw);
  if (status >= 500) return new PlatformError("TRANSIENT", message, retryAfterSec, raw);
  if (status >= 400) return new PlatformError("VALIDATION", message, undefined, raw);
  return new PlatformError("UNKNOWN", message, undefined, raw);
}

export async function linkedin(
  path: string,
  token: string,
  init: Omit<CallInit, "body" | "headers"> & { json?: unknown; headers?: Record<string, string> } = {},
): Promise<{ body: Record<string, unknown>; headers: Headers }> {
  const { json, headers, ...rest } = init;
  const res = await call(`${REST}/${path}`, {
    ...rest,
    headers: {
      Authorization: `Bearer ${token}`,
      "Linkedin-Version": VERSION,
      "X-Restli-Protocol-Version": "2.0.0",
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });
  const body = await readJson(res);
  if (!res.ok) throw linkedinError(res.status, body, retryAfter(res));
  return { body, headers: res.headers };
}

/** PUT bytes to an upload URL LinkedIn handed out. Returns the part's ETag (needed for video). */
export async function linkedinPut(url: string, body: Blob, token: string | null): Promise<string | null> {
  const res = await call(url, {
    method: "PUT",
    body,
    timeoutMs: 120_000,
    headers: { "Content-Type": "application/octet-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (!res.ok) throw linkedinError(res.status, await readJson(res), retryAfter(res));
  return res.headers.get("etag");
}

async function tokenRequest(params: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await call("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...params }),
  });
  const body = await readJson(res);
  if (res.status >= 500) throw linkedinError(res.status, body);
  if (!res.ok) throw new PlatformError("AUTH", String(body.error_description ?? "LinkedIn refused the sign-in."), undefined, { status: res.status, error: body.error });
  return body;
}

/** Names for company pages, by id. */
export async function organisations(ids: string[], token: string): Promise<Map<string, { name: string; handle: string | null }>> {
  const out = new Map<string, { name: string; handle: string | null }>();
  if (!ids.length) return out;
  const { body } = await linkedin(`organizationsLookup?ids=List(${ids.map(encodeURIComponent).join(",")})`, token);
  for (const [id, o] of Object.entries((body.results ?? {}) as Record<string, { localizedName?: string; vanityName?: string }>)) {
    out.set(id, { name: o.localizedName ?? `Company ${id}`, handle: o.vanityName ?? null });
  }
  return out;
}

export const linkedinProvider: Provider = {
  id: "linkedin",
  label: "LinkedIn",
  configured: () => !!(clientId() && clientSecret()),
  authUrl({ redirectUri, state }) {
    return `https://www.linkedin.com/oauth/v2/authorization?${new URLSearchParams({ response_type: "code", client_id: clientId(), redirect_uri: redirectUri, state, scope: SCOPES.join(" ") })}`;
  },
  async complete({ code, redirectUri }): Promise<Connection> {
    const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
    const token = String(t.access_token);
    const granted = String(t.scope ?? "").split(/[\s,]+/).filter(Boolean);
    const accessExpiresAt = inSeconds(t.expires_in)?.toISOString() ?? null;
    const refreshToken = t.refresh_token ? String(t.refresh_token) : null;
    const connectionExpiresAt = refreshToken ? (inSeconds(t.refresh_token_expires_in)?.toISOString() ?? null) : accessExpiresAt;

    const { body } = await linkedin("organizationAcls?q=roleAssignee&state=APPROVED&count=100&start=0", token);
    const acls = (body.elements ?? []) as { role: string; organization?: string; organizationTarget?: string }[];
    const ids = [
      ...new Set(
        acls
          .filter((a) => POSTING_ROLES.includes(a.role))
          .map((a) => (a.organization ?? a.organizationTarget ?? "").split(":").pop() ?? "")
          .filter(Boolean),
      ),
    ];
    const orgs = await organisations(ids, token);
    const targets: Target[] = ids.map((id) => ({
      platform: "LINKEDIN",
      externalId: id,
      displayName: orgs.get(id)?.name ?? `Company ${id}`,
      handle: orgs.get(id)?.handle ?? null,
      avatarUrl: null,
      accessToken: token,
      refreshToken,
      accessExpiresAt,
      connectionExpiresAt,
    }));
    return {
      targets,
      scopes: granted.length ? granted : SCOPES,
      declined: granted.length ? SCOPES.filter((s) => !granted.includes(s)) : [],
      authorisedBy: null,
      notes: refreshToken ? [] : ["LinkedIn sign-ins last 60 days. Admins are reminded before this one runs out."],
    };
  },
  async refresh(refreshToken): Promise<Refreshed> {
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
    return {
      accessToken: String(t.access_token),
      refreshToken: t.refresh_token ? String(t.refresh_token) : refreshToken,
      accessExpiresAt: inSeconds(t.expires_in),
      connectionExpiresAt: inSeconds(t.refresh_token_expires_in),
    };
  },
};
