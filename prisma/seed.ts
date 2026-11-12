// Seeds the first Super Admin and the LookAround organisation with its four
// brands. With SEED_DEMO=1 it also adds the PRD personas (§4), sandbox social
// accounts and a handful of sample posts so every screen has something in it.
//
//   pnpm db:seed
//
// Safe to re-run: it only creates what's missing.

import { PrismaClient, type Platform } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

const BRANDS = [
  { name: "LookAround", color: "#4F46E5", description: "Parent brand — company news, culture and hiring.", approvalRequired: false },
  { name: "GoLookAround", color: "#2563EB", description: "Experiences marketplace — trips, retreats and events.", approvalRequired: true },
  { name: "EFM", color: "#0E9F6E", description: "Events and festival media.", approvalRequired: false },
  { name: "Range OS", color: "#D97706", description: "Product brand for Range OS.", approvalRequired: true },
];

const DEMO_ACCOUNTS: Record<string, { platform: Platform; name: string; handle: string }[]> = {
  LookAround: [
    { platform: "INSTAGRAM", name: "LookAround", handle: "@lookaround.in" },
    { platform: "LINKEDIN", name: "LookAround Private Limited", handle: "lookaround" },
  ],
  GoLookAround: [
    { platform: "INSTAGRAM", name: "GoLookAround", handle: "@golookaround" },
    { platform: "FACEBOOK", name: "GoLookAround", handle: "GoLookAround" },
    { platform: "LINKEDIN", name: "GoLookAround", handle: "golookaround" },
    { platform: "YOUTUBE", name: "GoLookAround", handle: "@GoLookAround" },
  ],
  EFM: [
    { platform: "INSTAGRAM", name: "EFM", handle: "@efm.live" },
    { platform: "FACEBOOK", name: "EFM Live", handle: "EFMLive" },
  ],
  "Range OS": [
    { platform: "LINKEDIN", name: "Range OS", handle: "range-os" },
    { platform: "YOUTUBE", name: "Range OS", handle: "@RangeOS" },
  ],
};

const SCOPES: Record<Platform, string[]> = {
  INSTAGRAM: ["instagram_business_basic", "instagram_business_content_publish"],
  FACEBOOK: ["pages_show_list", "pages_manage_posts", "pages_read_engagement"],
  LINKEDIN: ["w_organization_social", "r_organization_social"],
  YOUTUBE: ["youtube.upload", "youtube.readonly"],
};

const hours = (h: number) => new Date(Date.now() + h * 3_600_000);

async function main() {
  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@lookaround.in").toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? "change-me-now";
  const passwordHash = await bcrypt.hash(password, 12);

  const admin = await db.user.upsert({
    where: { email },
    update: {},
    create: { email, name: process.env.SEED_ADMIN_NAME ?? "Platform Owner", passwordHash, isSuperAdmin: true },
  });
  console.log(`Super Admin: ${email}`);

  let org = await db.organisation.findFirst({ where: { name: "LookAround Private Limited" } });
  if (!org) {
    org = await db.organisation.create({ data: { name: "LookAround Private Limited", description: "Parent company for all LookAround brands." } });
    console.log("Created organisation LookAround Private Limited");
  }
  for (const b of BRANDS) {
    const exists = await db.brand.findFirst({ where: { orgId: org.id, name: b.name } });
    if (!exists) await db.brand.create({ data: { ...b, orgId: org.id, defaultHashtags: [] } });
  }

  if (process.env.SEED_DEMO !== "1") return;
  if ((await db.post.count()) > 0) {
    console.log("Posts already exist — skipping demo data.");
    return;
  }

  // Personas from PRD §4 — illustrative; replace with real team members.
  const personas = [
    { name: "Aarav Mehta", email: "aarav+demo@lookaround.in", role: "ADMIN" as const },
    { name: "Meera Iyer", email: "meera+demo@lookaround.in", role: "CONTENT_MANAGER" as const },
    { name: "Rohan Kapoor", email: "rohan+demo@lookaround.in", role: "VIEWER" as const },
  ];
  const people: Record<string, string> = {};
  for (const p of personas) {
    const u = await db.user.upsert({ where: { email: p.email }, update: {}, create: { name: p.name, email: p.email, passwordHash } });
    people[p.role] = u.id;
    const has = await db.membership.findFirst({ where: { userId: u.id, orgId: org.id, brandId: null } });
    if (!has) await db.membership.create({ data: { userId: u.id, orgId: org.id, role: p.role } });
  }
  const meera = people.CONTENT_MANAGER;
  const aarav = people.ADMIN;

  const brands = await db.brand.findMany({ where: { orgId: org.id } });
  const byName = Object.fromEntries(brands.map((b) => [b.name, b]));
  const accounts: Record<string, Record<string, string>> = {};
  for (const [brandName, list] of Object.entries(DEMO_ACCOUNTS)) {
    const brand = byName[brandName];
    accounts[brandName] = {};
    for (const a of list) {
      const externalId = `sandbox-${a.platform.toLowerCase()}-${brand.id.slice(-6)}`;
      const acc = await db.socialAccount.upsert({
        where: { brandId_platform_externalId: { brandId: brand.id, platform: a.platform, externalId } },
        update: {},
        create: {
          brandId: brand.id,
          platform: a.platform,
          externalId,
          displayName: a.name,
          handle: a.handle,
          isSimulated: true,
          scopes: SCOPES[a.platform],
          lastSyncedAt: new Date(),
        },
      });
      accounts[brandName][a.platform] = acc.id;
    }
  }

  const asset = async (brandName: string, slug: string, name: string, tags: string[]) =>
    db.mediaAsset.create({
      data: {
        brandId: byName[brandName].id,
        name,
        mime: "image/svg+xml",
        kind: "IMAGE",
        size: 2048,
        width: 1080,
        height: 1350,
        storageKey: `demo/${slug}.svg`,
        url: `/demo/${slug}.svg`,
        uploadedById: meera,
        tags,
      },
    });

  const monsoon = await asset("GoLookAround", "monsoon-escapes", "Monsoon escapes — cover.svg", ["monsoon", "campaign"]);
  const trek = await asset("GoLookAround", "sunrise-trek", "Sunrise trek.svg", ["trek"]);
  const wellness = await asset("GoLookAround", "gla-wellness", "Wellness retreat.svg", ["wellness"]);
  const founder = await asset("LookAround", "founder-notes", "Founder notes Q3.svg", ["culture"]);
  const range = await asset("Range OS", "range-os-launch", "Range OS 2.0 launch.svg", ["launch"]);
  const efm = await asset("EFM", "efm-lineup", "December lineup.svg", ["lineup"]);

  const campaign = await db.campaign.upsert({
    where: { brandId_name: { brandId: byName.GoLookAround.id, name: "Monsoon 2026" } },
    update: {},
    create: { brandId: byName.GoLookAround.id, name: "Monsoon 2026" },
  });

  type V = { platform: Platform; format: string; status?: "DRAFT" | "SCHEDULED" | "PUBLISHED" | "FAILED"; caption?: string; title?: string; error?: string };
  const post = async (o: {
    brand: string;
    title: string;
    caption: string;
    type: "IMAGE" | "TEXT" | "CAROUSEL";
    status: "DRAFT" | "READY_FOR_REVIEW" | "SCHEDULED" | "COMPLETED" | "REJECTED";
    at?: Date;
    media?: string[];
    variants: V[];
    by?: string;
    campaignId?: string;
  }) => {
    const p = await db.post.create({
      data: {
        brandId: byName[o.brand].id,
        createdById: o.by ?? meera,
        title: o.title,
        baseCaption: o.caption,
        contentType: o.type,
        status: o.status,
        scheduledAt: o.at,
        campaignId: o.campaignId,
        media: { create: (o.media ?? []).map((assetId, position) => ({ assetId, position })) },
      },
    });
    for (const v of o.variants) {
      await db.platformVariant.create({
        data: {
          postId: p.id,
          accountId: accounts[o.brand][v.platform],
          format: v.format,
          caption: v.caption,
          title: v.title,
          publishAt: o.at,
          status: v.status ?? (o.status === "SCHEDULED" ? "SCHEDULED" : "DRAFT"),
          platformPostId: v.status === "PUBLISHED" ? `sim_${v.platform.toLowerCase()}_seed${p.id.slice(-4)}` : null,
          publishedAt: v.status === "PUBLISHED" ? o.at : null,
          attempts: v.status === "PUBLISHED" || v.status === "FAILED" ? 1 : 0,
          lastError: v.error,
          lastErrorClass: v.error ? "VALIDATION" : null,
        },
      });
    }
    return p;
  };

  await post({
    brand: "GoLookAround",
    title: "Monsoon escapes — hero carousel",
    caption: "The hills are calling and the clouds are low. ☁️ Three monsoon escapes within a day's drive of Bengaluru — pick yours. #Monsoon #WeekendGetaway #GoLookAround",
    type: "IMAGE",
    status: "SCHEDULED",
    at: hours(26),
    media: [monsoon.id],
    campaignId: campaign.id,
    variants: [
      { platform: "INSTAGRAM", format: "FEED" },
      { platform: "FACEBOOK", format: "PHOTO" },
      { platform: "LINKEDIN", format: "IMAGE", caption: "Monsoon is our busiest season for short getaways. Here are the three escapes our customers booked most this year." },
    ],
  });
  await post({
    brand: "GoLookAround",
    title: "Sunrise trek — weekend departures",
    caption: "Up at 4, on the ridge by 6. Sunrise treks every Saturday this month. Link in bio. #Trekking #Sunrise",
    type: "IMAGE",
    status: "READY_FOR_REVIEW",
    at: hours(50),
    media: [trek.id],
    variants: [
      { platform: "INSTAGRAM", format: "FEED" },
      { platform: "FACEBOOK", format: "PHOTO" },
    ],
  });
  await post({
    brand: "GoLookAround",
    title: "Wellness retreat teaser",
    caption: "Three nights in Rishikesh. No phones before breakfast. #Wellness",
    type: "IMAGE",
    status: "DRAFT",
    media: [wellness.id],
    variants: [{ platform: "INSTAGRAM", format: "FEED" }],
  });
  await post({
    brand: "GoLookAround",
    title: "Customer story: Coorg homestay",
    caption: "\"We came for the coffee and stayed for the rain.\" — Priya, booked in July. #CustomerStories",
    type: "IMAGE",
    status: "COMPLETED",
    at: hours(-20),
    media: [monsoon.id],
    variants: [
      { platform: "INSTAGRAM", format: "FEED", status: "PUBLISHED" },
      { platform: "FACEBOOK", format: "PHOTO", status: "FAILED", error: "Facebook rejected the photo: the image could not be fetched from the media URL (simulated)." },
    ],
  });
  await post({
    brand: "LookAround",
    title: "Founder notes — Q3",
    caption: "Q3 in one line: fewer tools, more trips. A few notes on what we learned building four brands on one team.",
    type: "IMAGE",
    status: "SCHEDULED",
    at: hours(72),
    media: [founder.id],
    by: aarav,
    variants: [
      { platform: "LINKEDIN", format: "IMAGE" },
      { platform: "INSTAGRAM", format: "FEED", caption: "Fewer tools, more trips. Notes from Q3 → link in bio. #FounderNotes" },
    ],
  });
  await post({
    brand: "LookAround",
    title: "We're hiring: content designer",
    caption: "We're hiring a content designer to help four brands tell better stories. Bengaluru, hybrid. DM us or apply via the link.",
    type: "TEXT",
    status: "COMPLETED",
    at: hours(-48),
    variants: [{ platform: "LINKEDIN", format: "TEXT", status: "PUBLISHED" }],
  });
  await post({
    brand: "Range OS",
    title: "Range OS 2.0 — early access",
    caption: "Range OS 2.0 is in early access. Faster scheduling, a new reports view and offline mode for field teams.",
    type: "IMAGE",
    status: "REJECTED",
    at: hours(96),
    media: [range.id],
    variants: [{ platform: "LINKEDIN", format: "IMAGE" }],
  });
  await post({
    brand: "EFM",
    title: "December lineup reveal",
    caption: "The December lineup is here. 🎶 Two stages, one weekend, Bengaluru. Tickets Friday. #EFM #LiveMusic",
    type: "IMAGE",
    status: "SCHEDULED",
    at: hours(5),
    media: [efm.id],
    variants: [
      { platform: "INSTAGRAM", format: "FEED" },
      { platform: "FACEBOOK", format: "PHOTO" },
    ],
  });

  const review = await db.post.findFirstOrThrow({ where: { title: "Sunrise trek — weekend departures" } });
  await db.approval.create({ data: { postId: review.id, requestedById: meera } });
  const rejected = await db.post.findFirstOrThrow({ where: { title: "Range OS 2.0 — early access" } });
  await db.approval.create({
    data: { postId: rejected.id, requestedById: meera, reviewerId: aarav, decision: "REJECTED", comment: "Hold until the pricing page is live — and swap 'offline mode' for 'works offline'.", decidedAt: new Date() },
  });

  await db.notification.createMany({
    data: [
      { userId: admin.id, type: "approval.requested", title: "Meera Iyer submitted \"Sunrise trek — weekend departures\" for review", link: `/posts/${review.id}`, brandId: byName.GoLookAround.id },
      { userId: aarav, type: "approval.requested", title: "Meera Iyer submitted \"Sunrise trek — weekend departures\" for review", link: `/posts/${review.id}`, brandId: byName.GoLookAround.id },
      { userId: meera, type: "approval.rejected", title: "Aarav Mehta returned \"Range OS 2.0 — early access\"", body: "Hold until the pricing page is live.", link: `/posts/${rejected.id}`, brandId: byName["Range OS"].id },
    ],
  });
  console.log("Demo data created. Demo users sign in with the same password as the Super Admin.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
