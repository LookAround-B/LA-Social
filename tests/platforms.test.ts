// Platform modules against recorded-style responses. No network, no database.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, afterEach, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";

process.env.META_APP_ID = "app";
process.env.META_APP_SECRET = "meta-secret";
process.env.LINKEDIN_CLIENT_ID = "li";
process.env.LINKEDIN_CLIENT_SECRET = "li-secret";
process.env.GOOGLE_CLIENT_ID = "g";
process.env.GOOGLE_CLIENT_SECRET = "g-secret";

import { facebook } from "../src/lib/publishing/live/facebook";
import { instagram } from "../src/lib/publishing/live/instagram";
import { linkedin, littleText, plainText } from "../src/lib/publishing/live/linkedin";
import { youtube } from "../src/lib/publishing/live/youtube";
import { PlatformError, call } from "../src/lib/platform-api/http";
import { metaError, metaProvider, parseSignedRequest } from "../src/lib/platform-api/meta";
import { linkedinError, linkedinProvider } from "../src/lib/platform-api/linkedin";
import { googleError, googleProvider } from "../src/lib/platform-api/google";
import { validateVariant } from "../src/lib/validation";
import type { PublishContext } from "../src/lib/publishing/adapters";

type Sent = { method: string; url: URL; headers: Headers; body: string };
type Reply = { status?: number; json?: unknown; headers?: Record<string, string> };

const realFetch = globalThis.fetch;
let sent: Sent[] = [];

/** Replaces fetch with a handler and records every request. */
function fake(handler: (r: Sent) => Reply) {
  sent = [];
  globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const b = init.body;
    const body = b instanceof URLSearchParams ? b.toString() : b instanceof FormData ? [...b.keys()].join("&") : b instanceof Blob ? `<${b.size} bytes>` : String(b ?? "");
    const r = { method: init.method ?? "GET", url: new URL(String(input)), headers: new Headers(init.headers), body };
    sent.push(r);
    const { status = 200, json, headers } = handler(r);
    return new Response(json === undefined ? null : JSON.stringify(json), { status, headers });
  }) as typeof fetch;
}
afterEach(() => {
  globalThis.fetch = realFetch;
});

function ctx(o: { format: string; caption?: string; title?: string; media?: Record<string, unknown>[]; linkUrl?: string; ref?: string; visibility?: string; externalId?: string }): PublishContext {
  return {
    variant: { id: "v1", format: o.format, tags: ["a"], visibility: o.visibility ?? null, madeForKids: false, platformPostId: o.ref ?? null, createdAt: new Date(0) },
    post: { id: "p1", title: "INTERNAL WORKING TITLE", linkUrl: o.linkUrl ?? null },
    account: { id: "a1", externalId: o.externalId ?? "100" },
    media: o.media ?? [],
    thumbnail: null,
    caption: o.caption ?? "Hello",
    title: o.title ?? null,
    description: null,
  } as unknown as PublishContext;
}
const jpg = { name: "a.jpg", mime: "image/jpeg", url: "https://blob.example/a.jpg", size: 10, storageKey: "brands/a.jpg" };
const trace = (text: string) => ({ since: new Date("2026-11-23T10:00:00Z"), texts: [text] });
const classOf = async (p: Promise<unknown>) => p.then(() => "ok", (e) => (e as PlatformError).errorClass);

describe("facebook", () => {
  it("posts text with the token in a header, never in the URL", async () => {
    fake((r) => (r.method === "POST" ? { json: { id: "100_1" } } : { json: { permalink_url: "https://facebook.com/100_1" } }));
    assert.deepEqual(await facebook.publish(ctx({ format: "TEXT" }), "TOKEN"), { kind: "published", platformPostId: "100_1", permalink: "https://facebook.com/100_1" });
    assert.equal(sent[0].url.pathname, "/v27.0/100/feed");
    assert.equal(sent[0].headers.get("authorization"), "Bearer TOKEN");
    for (const r of sent) assert.ok(!r.url.href.includes("TOKEN"));
  });
  it("still counts as published when the link can't be read afterwards", async () => {
    fake((r) => (r.method === "POST" ? { json: { id: "100_1" } } : { status: 500, json: {} }));
    assert.deepEqual(await facebook.publish(ctx({ format: "TEXT" }), "T"), { kind: "published", platformPostId: "100_1", permalink: null });
  });
  it("uploads each photo unpublished, then one post", async () => {
    let n = 0;
    fake((r) => (r.url.pathname.endsWith("/photos") ? { json: { id: `ph${++n}` } } : { json: { id: "100_2" } }));
    await facebook.publish(ctx({ format: "MULTI_PHOTO", media: [jpg, jpg] }), "T");
    assert.ok(sent.slice(0, 2).every((r) => r.body.includes("published=false")));
    const feed = new URLSearchParams(sent[2].body);
    assert.equal(feed.get("attached_media[1]"), '{"media_fbid":"ph2"}');
  });
  it("runs the three reel steps and waits for processing", async () => {
    fake((r) => (r.body.includes("upload_phase=start") ? { json: { video_id: "77", upload_url: "https://rupload.facebook.com/video-upload/77" } } : { json: { success: true } }));
    assert.deepEqual(await facebook.publish(ctx({ format: "REEL", media: [{ ...jpg, url: "https://blob.example/v.mp4" }] }), "T"), { kind: "submitted", platformPostId: "77" });
    assert.equal(sent[1].headers.get("file_url"), "https://blob.example/v.mp4");
    assert.match(sent[2].body, /upload_phase=finish/);
    assert.match(sent[2].body, /video_state=PUBLISHED/);
  });
  it("finds only a matching post inside the window", async () => {
    fake(() => ({ json: { data: [{ id: "old", message: "Hello", created_time: "2026-11-22T10:00:00+0000" }, { id: "new", message: "Hello ", created_time: "2026-11-23T10:05:00+0000" }] } }));
    assert.equal((await facebook.findExisting(ctx({ format: "TEXT" }), "T", trace("Hello")))?.platformPostId, "new");
    assert.equal(await facebook.findExisting(ctx({ format: "TEXT" }), "T", trace("Something else")), null);
  });
});

describe("instagram", () => {
  it("creates a container, waits, then publishes it once", async () => {
    fake((r) =>
      r.url.pathname.endsWith("/media") ? { json: { id: "c1" } } : r.url.pathname.endsWith("/media_publish") ? { json: { id: "m1" } } : r.url.pathname.endsWith("/c1") ? { json: { status_code: "FINISHED" } } : { json: { permalink: "https://instagram.com/p/x" } },
    );
    assert.deepEqual(await instagram.publish(ctx({ format: "FEED", media: [jpg] }), "T"), { kind: "published", platformPostId: "m1", permalink: "https://instagram.com/p/x" });
    assert.equal(sent.filter((r) => r.url.pathname.endsWith("/media_publish")).length, 1);
  });
  it("hands a reel over for processing without publishing it yet", async () => {
    fake(() => ({ json: { id: "c9" } }));
    assert.deepEqual(await instagram.publish(ctx({ format: "REEL", media: [{ ...jpg, mime: "video/mp4" }] }), "T"), { kind: "submitted", platformPostId: "container:c9" });
    assert.equal(sent.length, 1);
  });
  it("never publishes a container that already went out", async () => {
    fake((r) => (r.url.pathname.endsWith("/c9") ? { json: { status_code: "PUBLISHED" } } : { json: { data: [{ id: "m9", caption: "Hello", timestamp: "2026-11-23T10:05:00+0000", permalink: "https://ig/x" }] } }));
    assert.deepEqual(await instagram.getStatus(ctx({ format: "REEL", ref: "container:c9" }), "T"), { kind: "published", platformPostId: "m9", permalink: "https://ig/x" });
    assert.ok(sent.every((r) => r.method === "GET"));
  });
  it("refuses PNGs and files that aren't on a public address", async () => {
    fake(() => ({ json: { id: "x" } }));
    assert.equal(await classOf(instagram.publish(ctx({ format: "FEED", media: [{ ...jpg, mime: "image/png" }] }), "T")), "VALIDATION");
    assert.equal(await classOf(instagram.publish(ctx({ format: "FEED", media: [{ ...jpg, url: "/api/media/local/x" }] }), "T")), "VALIDATION");
    assert.equal(sent.length, 0);
  });
});

describe("linkedin", () => {
  it("escapes reserved characters and keeps hashtags", () => {
    assert.equal(littleText("Go (now) #Travel_2026 a_b"), "Go \\(now\\) {hashtag|\\#|Travel\\_2026} a\\_b");
    assert.equal(littleText("We're #1! C# https://x.in/a#b"), "We're \\#1! C\\# https://x.in/a\\#b");
    for (const t of ["Go (now) #Travel_2026 a_b", "a*b ~c~ {d} [e] <f> @g |h| back\\slash #tag #tag2", "हिन्दी #यात्रा", "We're #1! C#"]) assert.equal(plainText(littleText(t)), t);
  });
  it("posts as the company page and reads the id from the header", async () => {
    fake(() => ({ status: 201, headers: { "x-restli-id": "urn:li:share:5" } }));
    assert.deepEqual(await linkedin.publish(ctx({ format: "TEXT" }), "T"), { kind: "published", platformPostId: "urn:li:share:5", permalink: "https://www.linkedin.com/feed/update/urn:li:share:5/" });
    assert.equal(JSON.parse(sent[0].body).author, "urn:li:organization:100");
    assert.ok(sent[0].headers.get("linkedin-version"));
  });
  it("never leaks the internal working title into a link post", async () => {
    fake(() => ({ status: 201, headers: { "x-restli-id": "urn:li:share:6" } }));
    await linkedin.publish(ctx({ format: "ARTICLE", caption: "First line\nSecond", linkUrl: "https://golookaround.com/x" }), "T");
    assert.equal(JSON.parse(sent[0].body).content.article.title, "First line");
    assert.ok(!sent[0].body.includes("INTERNAL"));
  });
  it("creates the post only once the video is available", async () => {
    let status = "PROCESSING";
    fake((r) => (r.method === "POST" ? { status: 201, headers: { "x-restli-id": "urn:li:ugcPost:7" } } : { json: { status } }));
    const c = ctx({ format: "VIDEO", ref: "video:urn:li:video:1" });
    assert.equal((await linkedin.getStatus(c, "T")).kind, "submitted");
    status = "AVAILABLE";
    assert.equal((await linkedin.getStatus(c, "T")).kind, "published");
    assert.equal(sent.filter((r) => r.method === "POST").length, 1);
  });
  it("recognises its own post despite the escaping", async () => {
    fake(() => ({ json: { elements: [{ id: "urn:li:share:8", commentary: littleText("Hi (all) #Go"), publishedAt: Date.parse("2026-11-23T10:05:00Z") }] } }));
    assert.equal((await linkedin.findExisting(ctx({ format: "TEXT" }), "T", trace("Hi (all) #Go")))?.platformPostId, "urn:li:share:8");
  });
});

describe("youtube", () => {
  const size = 20 * 1024 * 1024;
  const video = { name: "v.mp4", mime: "video/mp4", url: "/api/media/local/test/v.mp4", storageKey: "local/__test__/v.mp4", size };
  before(() => {
    mkdirSync(".uploads/__test__", { recursive: true });
    writeFileSync(".uploads/__test__/v.mp4", Buffer.alloc(size));
  });
  after(() => rmSync(".uploads/__test__", { recursive: true, force: true }));

  it("uploads in chunks, following what YouTube confirms", async () => {
    fake((r): Reply => {
      if (r.method === "POST") return { headers: { location: "https://upload.example/session" } };
      const end = Number(r.headers.get("content-range")!.match(/-(\d+)\//)![1]);
      return end === size - 1 ? { status: 201, json: { id: "VID" } } : { status: 308, headers: { range: `bytes=0-${end}` } };
    });
    assert.deepEqual(await youtube.publish(ctx({ format: "VIDEO", title: "T", media: [video] }), "T"), { kind: "submitted", platformPostId: "VID" });
    assert.deepEqual(sent.slice(1).map((r) => r.headers.get("content-range")), [`bytes 0-16777215/${size}`, `bytes 16777216-${size - 1}/${size}`]);
    assert.equal(JSON.parse(sent[0].body).status.selfDeclaredMadeForKids, false);
  });
  it("carries on an interrupted upload from the last confirmed byte", async () => {
    fake((r): Reply => {
      const range = r.headers.get("content-range")!;
      if (range.startsWith("bytes */")) return { status: 308, headers: { range: "bytes=0-16777215" } };
      return { status: 201, json: { id: "VID" } };
    });
    assert.deepEqual(await youtube.getStatus(ctx({ format: "VIDEO", ref: "session:https://upload.example/s", media: [video] }), "T"), { kind: "submitted", platformPostId: "VID" });
    assert.equal(sent[1].headers.get("content-range"), `bytes 16777216-${size - 1}/${size}`);
  });
  it("says so when YouTube changes the visibility", async () => {
    fake(() => ({ json: { items: [{ status: { uploadStatus: "processed", privacyStatus: "private" } }] } }));
    const r = await youtube.getStatus(ctx({ format: "VIDEO", ref: "VID", visibility: "public" }), "T");
    assert.equal(r.kind, "published");
    assert.match((r as { warning?: string }).warning!, /private instead of public/);
  });
  it("doesn't mistake a rejected video for a live one", async () => {
    fake((r) =>
      r.url.pathname.endsWith("/channels") ? { json: { items: [{ contentDetails: { relatedPlaylists: { uploads: "UU" } } }] } }
      : r.url.pathname.endsWith("/playlistItems") ? { json: { items: [{ snippet: { title: "T", publishedAt: "2026-11-23T10:05:00Z", resourceId: { videoId: "BAD" } } }] } }
      : { json: { items: [{ status: { uploadStatus: "rejected" } }] } },
    );
    assert.equal(await youtube.findExisting(ctx({ format: "VIDEO" }), "T", trace("T")), null);
  });
});

describe("error classes (PRD 10.2)", () => {
  it("meta", () => {
    const c = (code: number, status = 400) => metaError(status, { error: { code, message: "m" } }).errorClass;
    assert.deepEqual([c(190), c(10), c(200), c(4), c(9), c(80002), c(1, 500), c(2), c(506), c(100)], ["AUTH", "AUTH", "AUTH", "RATE_LIMITED", "RATE_LIMITED", "RATE_LIMITED", "TRANSIENT", "TRANSIENT", "VALIDATION", "VALIDATION"]);
  });
  it("linkedin", () => {
    assert.deepEqual([401, 403, 429, 500, 422].map((s) => linkedinError(s, {}).errorClass), ["AUTH", "AUTH", "RATE_LIMITED", "TRANSIENT", "VALIDATION"]);
  });
  it("youtube", () => {
    const c = (status: number, reason: string) => googleError(status, { error: { message: "m", errors: [{ reason }] } }).errorClass;
    assert.deepEqual([c(403, "quotaExceeded"), c(400, "uploadLimitExceeded"), c(401, "authError"), c(403, "insufficientPermissions"), c(400, "invalidTitle"), c(503, "backendError")], ["RATE_LIMITED", "RATE_LIMITED", "AUTH", "AUTH", "VALIDATION", "TRANSIENT"]);
  });
  it("a dropped connection is transient", async () => {
    globalThis.fetch = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    assert.equal(await classOf(call("https://graph.facebook.com/x")), "TRANSIENT");
  });
  it("a real 308 without Location comes back as a 308", async () => {
    const server = createServer((_, res) => res.writeHead(308, { range: "bytes=0-9" }).end()).listen(0);
    const res = await call(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { method: "PUT", body: "x" });
    server.close();
    assert.equal(res.status, 308);
    assert.equal(res.headers.get("range"), "bytes=0-9");
  });
});

describe("sign-in", () => {
  it("meta: finds Pages and their Instagram, skips Pages you can't post on", async () => {
    fake((r) => {
      const p = r.url.pathname;
      if (p.endsWith("/oauth/access_token")) return { json: { access_token: "USER" } };
      if (p.endsWith("/me/permissions")) return { json: { data: [{ permission: "pages_manage_posts", status: "granted" }, { permission: "instagram_basic", status: "declined" }] } };
      if (p.endsWith("/me/accounts"))
        return { json: { data: [{ id: "1", name: "GLA", access_token: "PAGE", tasks: ["CREATE_CONTENT"], instagram_business_account: { id: "9", username: "gla" } }, { id: "2", name: "ReadOnly", access_token: "P2", tasks: ["ANALYZE"] }] } };
      return { json: { id: "me1" } };
    });
    const c = await metaProvider.complete({ code: "c", redirectUri: "https://x/cb" });
    assert.deepEqual(c.targets.map((t) => [t.platform, t.externalId, t.accessToken]), [["FACEBOOK", "1", "PAGE"], ["INSTAGRAM", "9", "PAGE"]]);
    assert.deepEqual(c.declined, ["instagram_basic"]);
    assert.equal(c.authorisedBy, "me1");
    assert.match(c.notes[0], /ReadOnly was skipped/);
    for (const r of sent) assert.ok(!r.url.href.includes("meta-secret") && !r.url.href.includes("USER"));
  });
  it("linkedin: only pages the person can post to", async () => {
    fake((r) =>
      r.url.pathname.endsWith("/accessToken") ? { json: { access_token: "T", expires_in: 5184000, scope: "w_organization_social,r_organization_social,rw_organization_admin" } }
      : r.url.pathname.endsWith("/organizationAcls") ? { json: { elements: [{ role: "ADMINISTRATOR", organization: "urn:li:organization:5" }, { role: "ANALYST", organization: "urn:li:organization:6" }] } }
      : { json: { results: { 5: { localizedName: "GoLookAround", vanityName: "golookaround" } } } },
    );
    const c = await linkedinProvider.complete({ code: "c", redirectUri: "https://x/cb" });
    assert.deepEqual(c.targets.map((t) => [t.externalId, t.displayName]), [["5", "GoLookAround"]]);
    assert.ok(c.targets[0].connectionExpiresAt);
  });
  it("google: refuses a partial consent", async () => {
    fake(() => ({ json: { access_token: "T", refresh_token: "R", expires_in: 3600, scope: "https://www.googleapis.com/auth/youtube.readonly" } }));
    assert.equal(await classOf(googleProvider.complete({ code: "c", redirectUri: "https://x/cb" })), "AUTH");
  });
  it("google: a refused refresh means reconnect, an outage doesn't", async () => {
    fake(() => ({ status: 400, json: { error: "invalid_grant" } }));
    assert.equal(await classOf(googleProvider.refresh!("R")), "AUTH");
    fake(() => ({ status: 503, json: {} }));
    assert.equal(await classOf(googleProvider.refresh!("R")), "TRANSIENT");
  });
  it("meta callbacks: only a correctly signed request is believed", () => {
    const payload = Buffer.from(JSON.stringify({ user_id: "u1" })).toString("base64url");
    const sign = (k: string) => createHmac("sha256", k).update(payload).digest("base64url");
    assert.equal(parseSignedRequest(`${sign("meta-secret")}.${payload}`), "u1");
    assert.equal(parseSignedRequest(`${sign("wrong")}.${payload}`), null);
    assert.equal(parseSignedRequest("garbage"), null);
  });
});

describe("validation", () => {
  const media = [{ id: "1", kind: "IMAGE" as const, name: "a.png", mime: "image/png", size: 1000, width: 1080, height: 1350, url: "https://blob.example/a.png" }];
  const run = (simulated: boolean) => validateVariant({ platform: "INSTAGRAM", format: "FEED", caption: "x", simulated }, { contentType: "IMAGE", media });
  it("blocks a PNG for real Instagram, only warns in the sandbox", () => {
    assert.equal(run(false)[0]?.level, "error");
    assert.equal(run(true)[0]?.level, "warning");
  });
});
