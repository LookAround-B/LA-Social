// The publisher against a real database and a fake platform that misbehaves in
// the ways that cause double posts. Needs its own throwaway database:
//   TEST_DATABASE_URL=postgresql://…/lookaround_test pnpm test
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type { Platform, PrismaClient } from "@prisma/client";

const url = process.env.TEST_DATABASE_URL;
if (url) {
  if (!/test/.test(new URL(url).pathname)) throw new Error("TEST_DATABASE_URL must point at a database with 'test' in its name — it gets wiped.");
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
}
process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.META_APP_SECRET = "s";
process.env.GOOGLE_CLIENT_ID = "g";
process.env.GOOGLE_CLIENT_SECRET = "gs";

// The platform's side of the world.
const world = { posts: [] as { id: string; message: string; at: Date }[], mode: "ok" as "ok" | "lost-reply" | "dropped", canRead: true, igPublishes: 0, ytUploads: 0, ytToken: "good", refreshes: 0, calls: 0 };
const json = (body: unknown, status = 200, headers?: Record<string, string>) => new Response(JSON.stringify(body), { status, headers });

async function platform(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const u = new URL(String(input));
  const method = init.method ?? "GET";
  const p = u.pathname;
  const params = init.body instanceof URLSearchParams ? init.body : new URLSearchParams();
  world.calls++;
  const addPost = (message: string) => world.posts.push({ id: `fb_${world.posts.length + 1}`, message, at: new Date() });

  if (p.endsWith("/feed")) {
    if (world.mode === "dropped") throw new TypeError("fetch failed");
    addPost(params.get("message") ?? "");
    if (world.mode === "lost-reply") throw new TypeError("fetch failed"); // accepted, but we never heard back
    return json({ id: world.posts.at(-1)!.id });
  }
  if (p.endsWith("/published_posts")) {
    if (!world.canRead) return json({ error: { code: 2, message: "down" } }, 500);
    return json({ data: world.posts.map((x) => ({ id: x.id, message: x.message, created_time: x.at.toISOString(), permalink_url: `https://fb/${x.id}` })) });
  }
  if (p.endsWith("/media_publish")) {
    await new Promise((r) => setTimeout(r, 60));
    world.igPublishes++;
    return json({ id: "ig_1" });
  }
  if (p.endsWith("/container1")) return json({ status_code: "FINISHED" });

  if (u.hostname === "oauth2.googleapis.com") {
    world.refreshes++;
    world.ytToken = "fresh";
    return json({ access_token: "fresh", expires_in: 3600 });
  }
  if (u.hostname === "www.googleapis.com" || u.hostname === "upload.example") {
    if (new Headers(init.headers).get("authorization") !== `Bearer ${world.ytToken}`) return json({ error: { message: "Invalid Credentials", errors: [{ reason: "authError" }] } }, 401);
    if (method === "POST" && p.endsWith("/videos")) return new Response(null, { status: 200, headers: { location: "https://upload.example/s" } });
    if (method === "PUT") {
      world.ytUploads++;
      return json({ id: "VID" }, 201);
    }
    if (p.endsWith("/channels")) return json({ items: [{ contentDetails: { relatedPlaylists: { uploads: "UU" } } }] });
    if (p.endsWith("/playlistItems")) return json({ items: world.ytUploads ? [{ snippet: { title: "Video title", publishedAt: new Date().toISOString(), resourceId: { videoId: "VID" } } }] : [] });
    if (p.endsWith("/videos")) return json({ items: [{ status: { uploadStatus: "processed", privacyStatus: "public" } }] });
  }
  return json({ permalink_url: "https://fb/x", permalink: "https://ig/x" });
}

describe("publisher", { skip: url ? false : "set TEST_DATABASE_URL to run" }, () => {
  let db: PrismaClient;
  let run: (t?: "cron" | "manual" | "retry") => Promise<unknown>;
  let seal: (s: string) => string;
  let userId = "";
  let brandId = "";
  const realFetch = globalThis.fetch;

  before(async () => {
    ({ db } = await import("../src/lib/db"));
    ({ runPublisher: run } = await import("../src/lib/publishing/engine"));
    ({ encryptSecret: seal } = await import("../src/lib/crypto"));
    globalThis.fetch = platform as typeof fetch;
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync(".uploads/__engine__", { recursive: true });
    writeFileSync(".uploads/__engine__/v.mp4", Buffer.alloc(1024));
  });
  after(async () => {
    globalThis.fetch = realFetch;
    (await import("node:fs")).rmSync(".uploads/__engine__", { recursive: true, force: true });
    await db.$disconnect();
  });
  beforeEach(async () => {
    Object.assign(world, { posts: [], mode: "ok", canRead: true, igPublishes: 0, ytUploads: 0, ytToken: "good", refreshes: 0, calls: 0 });
    await db.$executeRawUnsafe(`TRUNCATE "Organisation","Brand","User","Post","PlatformVariant","PublishLog","SocialAccount","TokenSecret","MediaAsset","PostMedia","JobRun","Notification","AuditEvent" CASCADE`);
    const org = await db.organisation.create({ data: { name: "T" } });
    brandId = (await db.brand.create({ data: { orgId: org.id, name: "B" } })).id;
    userId = (await db.user.create({ data: { name: "U", email: "u@example.com" } })).id;
  });

  async function scheduled(o: { platform: Platform; format: string; caption?: string; title?: string; video?: boolean; refresh?: boolean; status?: "SCHEDULED" | "SUBMITTED"; ref?: string }) {
    const account = await db.socialAccount.create({
      data: { brandId, platform: o.platform, externalId: "100", displayName: "A", secret: { create: { encryptedAccess: seal("good"), encryptedRefresh: o.refresh ? seal("refresh") : null } } },
    });
    const asset = o.video ? await db.mediaAsset.create({ data: { brandId, name: "v.mp4", mime: "video/mp4", kind: "VIDEO", size: 1024, storageKey: "local/__engine__/v.mp4", url: "/api/media/local/x", uploadedById: userId } }) : null;
    const post = await db.post.create({
      data: {
        brandId,
        createdById: userId,
        title: "P",
        baseCaption: o.caption ?? "Hello",
        contentType: o.video ? "VIDEO" : "TEXT",
        status: "SCHEDULED",
        media: asset ? { create: [{ assetId: asset.id }] } : undefined,
        variants: { create: [{ accountId: account.id, format: o.format, title: o.title, publishAt: new Date(Date.now() - 1000), status: o.status ?? "SCHEDULED", platformPostId: o.ref, attempts: o.status === "SUBMITTED" ? 1 : 0, nextAttemptAt: o.status === "SUBMITTED" ? new Date(Date.now() - 1000) : null }] },
      },
      include: { variants: true },
    });
    return { account, post, id: post.variants[0].id };
  }
  const get = (id: string) => db.platformVariant.findUniqueOrThrow({ where: { id } });
  const due = (id: string) => db.platformVariant.update({ where: { id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });

  it("publishes to a real account and stores the id and link", async () => {
    const { id } = await scheduled({ platform: "FACEBOOK", format: "TEXT" });
    await run();
    const v = await get(id);
    assert.deepEqual([v.status, v.platformPostId, v.permalink], ["PUBLISHED", "fb_1", "https://fb/x"]);
  });

  it("doesn't post again when the platform accepted it but the reply was lost", async () => {
    const { id } = await scheduled({ platform: "FACEBOOK", format: "TEXT" });
    world.mode = "lost-reply";
    await run();
    assert.equal((await get(id)).status, "AWAITING_RETRY");
    world.mode = "ok";
    await due(id);
    await run();
    const v = await get(id);
    assert.deepEqual([v.status, v.platformPostId, world.posts.length], ["PUBLISHED", "fb_1", 1]);
  });

  it("recognises it even if the caption was edited before a manual retry", async () => {
    const { id, post } = await scheduled({ platform: "FACEBOOK", format: "TEXT" });
    world.mode = "lost-reply";
    await run();
    world.mode = "ok";
    await db.post.update({ where: { id: post.id }, data: { baseCaption: "Edited text" } });
    await db.platformVariant.update({ where: { id }, data: { status: "SCHEDULED", publishAt: new Date(), attempts: 0, lastError: null, lastErrorClass: null, nextAttemptAt: null } });
    await run("retry");
    assert.deepEqual([(await get(id)).status, world.posts.length], ["PUBLISHED", 1]);
  });

  it("does post again when the first attempt truly didn't land", async () => {
    const { id } = await scheduled({ platform: "FACEBOOK", format: "TEXT" });
    world.mode = "dropped";
    await run();
    world.mode = "ok";
    await due(id);
    await run();
    assert.deepEqual([(await get(id)).status, world.posts.length], ["PUBLISHED", 1]);
  });

  it("holds back when it can't check", async () => {
    const { id } = await scheduled({ platform: "FACEBOOK", format: "TEXT" });
    world.mode = "lost-reply";
    await run();
    world.mode = "ok";
    world.canRead = false;
    await due(id);
    await run();
    const v = await get(id);
    assert.deepEqual([v.status, world.posts.length], ["AWAITING_RETRY", 1]);
    assert.match(v.lastError!, /nothing was posted again/);
  });

  it("recovers a crash after the post landed without posting again", async () => {
    const { id } = await scheduled({ platform: "FACEBOOK", format: "TEXT" });
    world.posts.push({ id: "fb_1", message: "Hello", at: new Date() });
    await db.platformVariant.update({ where: { id }, data: { status: "PUBLISHING", attempts: 1, leaseUntil: new Date(Date.now() - 1000) } });
    await db.publishLog.create({ data: { variantId: id, attempt: 1, outcome: "started", requestSummary: { text: "Hello" } } });
    await run();
    assert.deepEqual([(await get(id)).status, world.posts.length], ["PUBLISHED", 1]);
  });

  it("gives up on a publish that keeps being interrupted", async () => {
    const { id } = await scheduled({ platform: "FACEBOOK", format: "TEXT" });
    await db.platformVariant.update({ where: { id }, data: { status: "PUBLISHING", attempts: 5, leaseUntil: new Date(Date.now() - 1000) } });
    await run();
    assert.deepEqual([(await get(id)).status, world.posts.length], ["FAILED", 0]);
  });

  it("makes a processed reel public once, even with three runs at the same moment", async () => {
    const { id } = await scheduled({ platform: "INSTAGRAM", format: "REEL", video: true, status: "SUBMITTED", ref: "container:container1" });
    // Hold every run at the moment it has read the queue, so all three believe the reel is theirs.
    const real = db.platformVariant.findMany;
    let waiting = 0;
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const findMany = async (args: { where?: { status?: unknown } }) => {
      const rows = await (real as (a: unknown) => Promise<unknown[]>).call(db.platformVariant, args);
      if (args.where?.status === "SUBMITTED") {
        if (++waiting === 3) release();
        await gate;
      }
      return rows;
    };
    Object.defineProperty(db.platformVariant, "findMany", { value: findMany, configurable: true, writable: true });
    try {
      await Promise.all([run(), run(), run()]);
    } finally {
      Object.defineProperty(db.platformVariant, "findMany", { value: real, configurable: true, writable: true });
    }
    assert.equal(waiting, 3);
    assert.deepEqual([(await get(id)).status, world.igPublishes], ["PUBLISHED", 1]);
  });

  it("refreshes a rejected YouTube token and carries on", async () => {
    const { id } = await scheduled({ platform: "YOUTUBE", format: "VIDEO", title: "Video title", video: true, refresh: true });
    world.ytToken = "something-else";
    await run();
    assert.deepEqual([(await get(id)).status, world.refreshes, world.ytUploads], ["SUBMITTED", 1, 1]);
    await due(id);
    await run();
    const v = await get(id);
    assert.deepEqual([v.status, v.permalink], ["PUBLISHED", "https://www.youtube.com/watch?v=VID"]);
  });

  it("doesn't upload twice when the sign-in lapses while a video processes", async () => {
    const { id, account } = await scheduled({ platform: "YOUTUBE", format: "VIDEO", title: "Video title", video: true });
    await run();
    assert.equal((await get(id)).status, "SUBMITTED");
    world.ytToken = "revoked";
    await due(id);
    await run();
    assert.equal((await get(id)).status, "PAUSED");
    assert.equal((await db.socialAccount.findUniqueOrThrow({ where: { id: account.id } })).status, "NEEDS_RECONNECTION");
    // An admin signs in again and resumes.
    world.ytToken = "good";
    await db.socialAccount.update({ where: { id: account.id }, data: { status: "CONNECTED" } });
    await db.platformVariant.update({ where: { id }, data: { status: "SCHEDULED", publishAt: new Date(), attempts: 0 } });
    await run();
    assert.deepEqual([(await get(id)).status, world.ytUploads], ["PUBLISHED", 1]);
  });

  it("never calls a platform for a sandbox account", async () => {
    const { id, account } = await scheduled({ platform: "FACEBOOK", format: "TEXT" });
    await db.socialAccount.update({ where: { id: account.id }, data: { isSimulated: true } });
    await run();
    assert.deepEqual([(await get(id)).status, world.calls], ["PUBLISHED", 0]);
  });

  it("keeps tokens out of the publish log", async () => {
    await scheduled({ platform: "FACEBOOK", format: "TEXT" });
    await run();
    assert.ok(!JSON.stringify(await db.publishLog.findMany()).includes("good"));
  });
});
