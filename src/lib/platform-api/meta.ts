import { createHmac, timingSafeEqual } from "node:crypto";
import { PlatformError, call, readJson, retryAfter } from "./http";
import type { Connection, Provider, Target } from "./types";

// Meta Graph API: Facebook Pages and the Instagram professional accounts
// linked to them, both through Facebook Login.

const VERSION = "v27.0";
export const GRAPH = `https://graph.facebook.com/${VERSION}`;
export const GRAPH_VIDEO = `https://graph-video.facebook.com/${VERSION}`;

// Requested together so one consent covers a brand's Page and its Instagram.
export const META_SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "instagram_basic", "instagram_content_publish", "business_management"];

const appId = () => process.env.META_APP_ID ?? "";
const appSecret = () => process.env.META_APP_SECRET ?? "";

type Params = Record<string, string | number | boolean | undefined>;

/** Proves to Meta that the call comes from our server, not from someone holding a stolen token. */
function proof(token: string) {
  return createHmac("sha256", appSecret()).update(token).digest("hex");
}

function clean(params: Params): Record<string, string> {
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
}

export function metaError(status: number, body: Record<string, unknown>, retryAfterSec?: number): PlatformError {
  const e = (body.error ?? {}) as { code?: number; error_subcode?: number; message?: string; error_user_msg?: string; is_transient?: boolean };
  const code = e.code ?? 0;
  const message = e.error_user_msg || e.message || `Meta returned HTTP ${status}.`;
  const raw = { status, code, subcode: e.error_subcode, message: e.message };
  if (code === 190 || code === 102 || code === 10 || (code >= 200 && code <= 299)) return new PlatformError("AUTH", message, undefined, raw);
  // 9 is Instagram's daily publishing limit.
  if ([4, 9, 17, 32, 341, 613].includes(code) || (code >= 80000 && code <= 80014) || status === 429) return new PlatformError("RATE_LIMITED", message, retryAfterSec, raw);
  if (code === 1 || code === 2 || e.is_transient || status >= 500) return new PlatformError("TRANSIENT", message, retryAfterSec, raw);
  if (status >= 400 && code) return new PlatformError("VALIDATION", message, undefined, raw);
  return new PlatformError("UNKNOWN", message, undefined, raw);
}

async function finish(res: Response): Promise<Record<string, unknown>> {
  const body = await readJson(res);
  if (!res.ok || body.error) throw metaError(res.status, body, retryAfter(res));
  return body;
}

export async function metaGet(path: string, params: Params, token: string): Promise<Record<string, unknown>> {
  const qs = new URLSearchParams({ ...clean(params), appsecret_proof: proof(token) });
  return finish(await call(`${GRAPH}/${path}?${qs}`, { headers: { Authorization: `Bearer ${token}` } }));
}

export async function metaPost(
  path: string,
  params: Params,
  token: string,
  opts: { base?: string; file?: { field: string; blob: Blob; name: string }; timeoutMs?: number } = {},
): Promise<Record<string, unknown>> {
  const fields = { ...clean(params), appsecret_proof: proof(token) };
  let body: BodyInit = new URLSearchParams(fields);
  if (opts.file) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    form.set(opts.file.field, opts.file.blob, opts.file.name);
    body = form;
  }
  return finish(await call(`${opts.base ?? GRAPH}/${path}`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body, timeoutMs: opts.timeoutMs }));
}

/** Meta's upload host takes either the bytes or a public URL to fetch them from. */
export async function metaUpload(url: string, token: string, source: { blob: Blob } | { fileUrl: string }): Promise<void> {
  const res =
    "blob" in source
      ? await call(url, {
          method: "POST",
          timeoutMs: 200_000,
          headers: { Authorization: `OAuth ${token}`, offset: "0", file_size: String(source.blob.size), "Content-Type": "application/octet-stream" },
          body: source.blob,
        })
      : await call(url, { method: "POST", timeoutMs: 120_000, headers: { Authorization: `OAuth ${token}`, file_url: source.fileUrl } });
  const body = await finish(res);
  if (body.success === false) throw new PlatformError("TRANSIENT", "Meta didn't accept the upload.", undefined, body);
}

async function oauthToken(params: Record<string, string>): Promise<Record<string, unknown>> {
  return finish(await call(`${GRAPH}/oauth/access_token`, { method: "POST", body: new URLSearchParams({ client_id: appId(), client_secret: appSecret(), ...params }) }));
}

type PageRow = {
  id: string;
  name: string;
  username?: string;
  access_token?: string;
  tasks?: string[];
  picture?: { data?: { url?: string } };
  instagram_business_account?: { id: string; username?: string; name?: string; profile_picture_url?: string };
};

export const metaProvider: Provider = {
  id: "meta",
  label: "Facebook & Instagram",
  configured: () => !!(appId() && appSecret()),
  authUrl({ redirectUri, state }) {
    const config = process.env.META_LOGIN_CONFIG_ID;
    const qs = new URLSearchParams({ client_id: appId(), redirect_uri: redirectUri, state, response_type: "code", ...(config ? { config_id: config } : { scope: META_SCOPES.join(",") }) });
    return `https://www.facebook.com/${VERSION}/dialog/oauth?${qs}`;
  },
  async complete({ code, redirectUri }): Promise<Connection> {
    const short = await oauthToken({ code, redirect_uri: redirectUri });
    // Page tokens taken from a long-lived user token don't expire on a timer.
    const long = await oauthToken({ grant_type: "fb_exchange_token", fb_exchange_token: String(short.access_token) });
    const userToken = String(long.access_token);

    const me = await metaGet("me", { fields: "id" }, userToken);
    const perms = ((await metaGet("me/permissions", {}, userToken)).data ?? []) as { permission: string; status: string }[];
    const scopes = perms.filter((p) => p.status === "granted" && p.permission !== "public_profile").map((p) => p.permission);
    const declined = perms.filter((p) => p.status !== "granted").map((p) => p.permission);

    const targets: Target[] = [];
    const notes: string[] = [];
    let after: string | undefined;
    for (let page = 0; page < 20; page++) {
      const res = await metaGet(
        "me/accounts",
        { fields: "id,name,username,access_token,tasks,picture{url},instagram_business_account{id,username,name,profile_picture_url}", limit: 100, after },
        userToken,
      );
      for (const p of (res.data ?? []) as PageRow[]) {
        if (!p.access_token || (p.tasks && !p.tasks.includes("CREATE_CONTENT") && !p.tasks.includes("MANAGE"))) {
          notes.push(`${p.name} was skipped: you don't have permission to post on that Page.`);
          continue;
        }
        const base = { accessToken: p.access_token, refreshToken: null, accessExpiresAt: null, connectionExpiresAt: null };
        targets.push({ ...base, platform: "FACEBOOK", externalId: p.id, displayName: p.name, handle: p.username ?? null, avatarUrl: p.picture?.data?.url ?? null });
        const ig = p.instagram_business_account;
        if (ig) {
          targets.push({ ...base, platform: "INSTAGRAM", externalId: ig.id, displayName: ig.name || ig.username || p.name, handle: ig.username ? `@${ig.username}` : null, avatarUrl: ig.profile_picture_url ?? null });
        } else {
          notes.push(`${p.name} has no Instagram professional account linked to it.`);
        }
      }
      const paging = res.paging as { next?: string; cursors?: { after?: string } } | undefined;
      after = paging?.cursors?.after;
      if (!paging?.next || !after) break;
    }
    return { targets, scopes, declined, authorisedBy: String(me.id), notes };
  },
};

/** Verifies the signed_request Meta posts to the deauthorise and data-deletion callbacks. Returns the user id, or null. */
export function parseSignedRequest(signed: string, secret = appSecret()): string | null {
  const [sig, payload] = signed.split(".");
  if (!sig || !payload || !secret) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { user_id?: string };
    return data.user_id ?? null;
  } catch {
    return null;
  }
}
