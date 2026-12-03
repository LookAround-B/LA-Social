"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma, VariantStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { AccessError, can, getAppContext, requireBrand } from "@/lib/access";
import { audit } from "@/lib/audit";
import { notifyBrandAdmins, notifyUsers } from "@/lib/notify";
import { PLATFORMS, findFormat } from "@/lib/platforms";
import { validateVariant } from "@/lib/validation";
import { dayKey, utcToZonedInput, zonedInputToUtc } from "@/lib/time";
import { FINAL_STATES, completeIfDone, runPublisher } from "@/lib/publishing/engine";

export type ActionResult<T = undefined> = { ok: true; message?: string; data?: T } | { ok: false; error: string };

const LOCK_WINDOW_MS = 5 * 60_000; // CAL-06
const IN_FLIGHT: VariantStatus[] = ["QUEUED", "PUBLISHING", "SUBMITTED"];

const VariantInput = z.object({
  accountId: z.string().min(1),
  format: z.string().min(1),
  caption: z.string().max(70_000).nullable(),
  title: z.string().max(200).nullable(),
  description: z.string().max(10_000).nullable(),
  tags: z.array(z.string().max(100)).max(60),
  visibility: z.enum(["public", "unlisted", "private"]).nullable(),
  madeForKids: z.boolean().nullable(),
  publishAt: z.string().nullable(),
});

const PostInput = z.object({
  id: z.string().nullable(),
  version: z.number().int().nullable(),
  brandId: z.string().min(1),
  title: z.string().trim().min(1, "Give the post a working title.").max(140),
  contentType: z.enum(["TEXT", "LINK", "IMAGE", "CAROUSEL", "VIDEO"]),
  baseCaption: z.string().max(70_000),
  linkUrl: z.string().trim().max(2000).nullable(),
  campaign: z.string().trim().max(80).nullable(),
  notes: z.string().max(5000).nullable(),
  mediaIds: z.array(z.string()).max(20),
  thumbnailId: z.string().nullable(),
  scheduledAt: z.string().nullable(),
  variants: z.array(VariantInput).min(1, "Pick at least one account to publish to."),
  intent: z.enum(["save", "submit", "schedule"]),
});

export type PostInputT = z.infer<typeof PostInput>;

function fail(error: string): ActionResult<never> {
  return { ok: false, error };
}

async function guard<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AccessError) return fail(err.message);
    console.error(err);
    return fail("Something went wrong saving that. Nothing was published — try again.");
  }
}

function revalidateAll() {
  for (const p of ["/", "/posts", "/calendar", "/approvals"]) revalidatePath(p);
}

/** True while any variant is publishing or due within the lock window. */
function isLocked(variants: { status: VariantStatus; publishAt: Date | null }[], now = Date.now()) {
  return variants.some((v) => IN_FLIGHT.includes(v.status) || (v.status === "SCHEDULED" && v.publishAt && v.publishAt.getTime() - now < LOCK_WINDOW_MS));
}


type ExistingPost = Prisma.PostGetPayload<{ include: { variants: true; media: true } }>;

/** Did anything an approver signed off on change? */
function contentChanged(
  existing: ExistingPost,
  input: PostInputT,
  mediaIds: string[],
  includeTimes: boolean,
  timeFor: (v: PostInputT["variants"][number]) => Date | null,
): boolean {
  if (existing.title !== input.title || existing.baseCaption !== input.baseCaption || existing.contentType !== input.contentType) return true;
  if ((existing.linkUrl ?? "") !== (input.contentType === "LINK" ? (input.linkUrl ?? "") : "")) return true;
  const before = existing.media.map((m) => `${m.role}:${m.assetId}`).join(",");
  const after = [...mediaIds.map((id) => `media:${id}`), ...(input.thumbnailId ? [`thumbnail:${input.thumbnailId}`] : [])].join(",");
  if (before !== after) return true;
  const live = existing.variants.filter((v) => v.status !== "CANCELLED");
  if (live.length !== input.variants.length) return true;
  for (const v of input.variants) {
    const prev = live.find((x) => x.accountId === v.accountId);
    if (!prev) return true;
    if (prev.format !== v.format || (prev.caption ?? null) !== v.caption || (prev.title ?? null) !== v.title || (prev.description ?? null) !== v.description) return true;
    if (prev.tags.join("|") !== v.tags.join("|") || (prev.visibility ?? null) !== v.visibility || (prev.madeForKids ?? null) !== v.madeForKids) return true;
    if (includeTimes && (prev.publishAt?.getTime() ?? null) !== (timeFor(v)?.getTime() ?? null)) return true;
  }
  return false;
}

export async function savePost(raw: PostInputT): Promise<ActionResult<{ id: string; version: number }>> {
  return guard<{ id: string; version: number }>(async () => {
    const parsed = PostInput.safeParse(raw);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
    const input = parsed.data;
    const ctx = await getAppContext();
    const brand = await requireBrand(input.brandId, "post.edit");

    const existing = input.id
      ? await db.post.findUnique({ where: { id: input.id }, include: { variants: true, media: { orderBy: { position: "asc" } } } })
      : null;
    if (input.id && (!existing || existing.brandId !== brand.id)) return fail("That post no longer exists.");
    if (existing) {
      if (input.version !== existing.version) return fail("Someone else saved this post after you opened it. Reload to see their changes before editing.");
      if (isLocked(existing.variants)) return fail("This post is publishing or due within 5 minutes, so it's locked. Cancel it from the post page if you need to stop it.");
      if (existing.status === "COMPLETED" && !existing.variants.some((v) => v.status === "FAILED")) return fail("This post has finished publishing. Duplicate it to reuse the content.");
    }

    // Accounts must belong to the brand and support the chosen format.
    const accounts = await db.socialAccount.findMany({ where: { id: { in: input.variants.map((v) => v.accountId) }, brandId: brand.id } });
    if (accounts.length !== new Set(input.variants.map((v) => v.accountId)).size) return fail("One of the selected accounts isn't connected to this brand.");
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    for (const v of input.variants) {
      const a = accountById.get(v.accountId)!;
      if (a.status === "DISCONNECTED") return fail(`${a.displayName} on ${PLATFORMS[a.platform].label} is disconnected.`);
      if (!findFormat(a.platform, input.contentType, v.format)) return fail(`${PLATFORMS[a.platform].label} can't publish that as ${v.format.toLowerCase()}.`);
    }

    const mediaIds = input.contentType === "TEXT" || input.contentType === "LINK" ? [] : input.mediaIds;
    const assets = await db.mediaAsset.findMany({ where: { id: { in: [...mediaIds, ...(input.thumbnailId ? [input.thumbnailId] : [])] }, brandId: brand.id } });
    if (assets.length !== new Set([...mediaIds, ...(input.thumbnailId ? [input.thumbnailId] : [])]).size) return fail("Some of the media isn't in this brand's library any more.");
    if (assets.some((a) => a.status !== "READY")) return fail("Some media is still being checked. Try again in a moment.");
    const assetById = new Map(assets.map((a) => [a.id, a]));
    const orderedMedia = mediaIds.map((id) => assetById.get(id)!);

    // Times: entered in the brand's timezone, stored in UTC (CAL-04).
    const tz = brand.timezone;
    const postAt = input.scheduledAt ? zonedInputToUtc(input.scheduledAt, tz) : null;
    const timeFor = (v: (typeof input.variants)[number]) => (v.publishAt ? zonedInputToUtc(v.publishAt, tz) : postAt);

    const wantsReview = input.intent === "submit";
    const wantsSchedule = input.intent === "schedule";
    if (wantsReview || wantsSchedule) {
      // Server-side confirmation of the editor's live validation (CON-03).
      for (const v of input.variants) {
        const a = accountById.get(v.accountId)!;
        const frozen = existing?.variants.find((x) => x.accountId === v.accountId && FINAL_STATES.includes(x.status));
        if (frozen) continue;
        const issues = validateVariant(
          { platform: a.platform, format: v.format, caption: v.caption ?? input.baseCaption, title: v.title, description: v.description, tags: v.tags, madeForKids: v.madeForKids, simulated: a.isSimulated },
          { contentType: input.contentType, media: orderedMedia, linkUrl: input.linkUrl },
        ).filter((i) => i.level === "error");
        if (issues.length) return fail(`${PLATFORMS[a.platform].label}: ${issues[0].message}`);
      }
    }
    if (wantsSchedule) {
      if (brand.approvalRequired && !(existing && ["APPROVED", "SCHEDULED"].includes(existing.status))) {
        return fail(`${brand.name} requires approval — submit it for review instead.`);
      }
      for (const v of input.variants) {
        const at = timeFor(v);
        const frozen = existing?.variants.find((x) => x.accountId === v.accountId && FINAL_STATES.includes(x.status));
        if (frozen) continue;
        if (!at) return fail("Pick a date and time to schedule.");
        if (at.getTime() < Date.now() + 60_000) return fail("That time is in the past. Pick a time at least a minute from now."); // CAL-07
      }
    }

    // Decide the post's next editorial state (PRD §8.1).
    let status = existing?.status ?? "DRAFT";
    let requestReview = false;
    // APR-04: changing approved content (caption, media or an existing schedule) sends it back for review.
    // Setting the first publish time on an approved post is not a change.
    const approvedChanged =
      brand.approvalRequired &&
      !!existing &&
      ["APPROVED", "SCHEDULED"].includes(existing.status) &&
      contentChanged(existing, input, mediaIds, existing.status === "SCHEDULED", timeFor);
    if (wantsReview) {
      if (!brand.approvalRequired) return fail(`${brand.name} doesn't need approval — schedule it directly.`);
      status = "READY_FOR_REVIEW";
      requestReview = existing?.status !== "READY_FOR_REVIEW";
    } else if (approvedChanged) {
      status = "READY_FOR_REVIEW";
      requestReview = true;
    } else if (wantsSchedule) {
      status = "SCHEDULED";
    } else if (existing?.status === "REJECTED") {
      status = "DRAFT";
    }

    const variantStatus = (accountId: string): VariantStatus => {
      const prev = existing?.variants.find((x) => x.accountId === accountId);
      if (prev && FINAL_STATES.includes(prev.status)) return prev.status;
      if (prev?.status === "PAUSED" && status === "SCHEDULED") return "PAUSED";
      return status === "SCHEDULED" ? "SCHEDULED" : "DRAFT";
    };

    const removed = existing?.variants.filter((x) => !input.variants.some((v) => v.accountId === x.accountId)) ?? [];
    if (removed.some((x) => x.status === "PUBLISHED")) return fail("You can't remove an account this post was already published to.");

    const postData = {
      title: input.title,
      contentType: input.contentType,
      baseCaption: input.baseCaption,
      linkUrl: input.contentType === "LINK" ? input.linkUrl || null : null,
      notes: input.notes || null,
      scheduledAt: postAt,
      status,
      campaignId: input.campaign
        ? (await db.campaign.upsert({ where: { brandId_name: { brandId: brand.id, name: input.campaign } }, update: {}, create: { brandId: brand.id, name: input.campaign } })).id
        : null,
    };

    const { id, version } = await db.$transaction(async (tx) => {
      const post = existing
        ? await tx.post.update({ where: { id: existing.id }, data: { ...postData, version: { increment: 1 } } })
        : await tx.post.create({ data: { ...postData, brandId: brand.id, createdById: ctx.user.id } });

      await tx.postMedia.deleteMany({ where: { postId: post.id } });
      const media: Prisma.PostMediaCreateManyInput[] = mediaIds.map((assetId, position) => ({ postId: post.id, assetId, position, role: "media" }));
      if (input.thumbnailId) media.push({ postId: post.id, assetId: input.thumbnailId, position: 0, role: "thumbnail" });
      if (media.length) await tx.postMedia.createMany({ data: media });

      if (removed.length) await tx.platformVariant.deleteMany({ where: { id: { in: removed.map((r) => r.id) } } });
      for (const v of input.variants) {
        const prev = existing?.variants.find((x) => x.accountId === v.accountId);
        if (prev && FINAL_STATES.includes(prev.status) && prev.status !== "FAILED") continue; // published/cancelled variants are frozen
        const data = {
          format: v.format,
          caption: v.caption,
          title: v.title,
          description: v.description,
          tags: v.tags,
          visibility: v.visibility,
          madeForKids: v.madeForKids,
          publishAt: timeFor(v),
          status: variantStatus(v.accountId),
        };
        if (prev) await tx.platformVariant.update({ where: { id: prev.id }, data });
        else await tx.platformVariant.create({ data: { ...data, postId: post.id, accountId: v.accountId } });
      }
      if (requestReview) {
        await tx.approval.updateMany({ where: { postId: post.id, decision: "PENDING" }, data: { decision: "REJECTED", comment: "Superseded by a newer submission.", decidedAt: new Date() } });
        await tx.approval.create({ data: { postId: post.id, requestedById: ctx.user.id } });
      }
      return { id: post.id, version: post.version };
    });

    const action = !existing ? "post.create" : wantsSchedule ? "post.schedule" : wantsReview ? "post.submit" : "post.update";
    await audit({ actorId: ctx.user.id, action, brandId: brand.id, orgId: brand.orgId, targetType: "post", targetId: id, metadata: { title: input.title, status } });
    if (requestReview) {
      await notifyBrandAdmins(brand.id, { type: "approval.requested", title: `${ctx.user.name} submitted "${input.title}" for review`, link: `/posts/${id}` }, ctx.user.id);
    }
    revalidateAll();
    revalidatePath(`/posts/${id}`);
    const message = approvedChanged
      ? "Saved. Because this was already approved, it has gone back for review."
      : status === "SCHEDULED"
        ? "Scheduled. It will publish automatically — you don't need to keep this open."
        : status === "READY_FOR_REVIEW"
          ? "Submitted for review. Approvers have been notified."
          : "Saved.";
    return { ok: true, message, data: { id, version } };
  });
}

async function loadForBrand(postId: string) {
  const post = await db.post.findUnique({ where: { id: postId }, include: { variants: true, brand: true } });
  if (!post) throw new AccessError("That post no longer exists.");
  return post;
}

export async function approvePost(postId: string, comment?: string): Promise<ActionResult> {
  return guard(async () => {
    const ctx = await getAppContext();
    const post = await loadForBrand(postId);
    const brand = await requireBrand(post.brandId, "post.approve");
    if (post.status !== "READY_FOR_REVIEW") return fail("This post isn't waiting for review.");
    if (post.createdById === ctx.user.id && !brand.allowSelfApproval && !ctx.user.isSuperAdmin) {
      return fail("You can't approve your own post on this brand. Ask another approver."); // APR-05
    }
    // Approval moves it straight to Scheduled when every variant has a future time (PRD §9.2).
    const schedulable = post.variants.filter((v) => !FINAL_STATES.includes(v.status));
    const allTimed = schedulable.length > 0 && schedulable.every((v) => v.publishAt && v.publishAt.getTime() > Date.now() + 60_000);
    await db.$transaction([
      db.post.update({ where: { id: postId }, data: { status: allTimed ? "SCHEDULED" : "APPROVED", version: { increment: 1 } } }),
      db.platformVariant.updateMany({ where: { postId, status: { in: ["DRAFT"] } }, data: { status: allTimed ? "SCHEDULED" : "DRAFT" } }),
      db.approval.updateMany({ where: { postId, decision: "PENDING" }, data: { decision: "APPROVED", reviewerId: ctx.user.id, comment: comment || null, decidedAt: new Date() } }),
    ]);
    await audit({ actorId: ctx.user.id, action: "post.approve", brandId: post.brandId, targetType: "post", targetId: postId, metadata: { title: post.title } });
    await notifyUsers([post.createdById].filter((id) => id !== ctx.user.id), {
      type: "approval.approved",
      title: `${ctx.user.name} approved "${post.title}"`,
      body: allTimed ? "It's scheduled and will publish automatically." : "Pick a time to schedule it.",
      link: `/posts/${postId}`,
      brandId: post.brandId,
    });
    revalidateAll();
    revalidatePath(`/posts/${postId}`);
    return { ok: true, message: allTimed ? "Approved and scheduled." : "Approved. It needs a publish time before it can be scheduled." };
  });
}

export async function rejectPost(postId: string, comment: string): Promise<ActionResult> {
  return guard(async () => {
    const ctx = await getAppContext();
    if (!comment.trim()) return fail("Add a comment so the creator knows what to change."); // APR-03
    const post = await loadForBrand(postId);
    await requireBrand(post.brandId, "post.approve");
    if (post.status !== "READY_FOR_REVIEW") return fail("This post isn't waiting for review.");
    await db.$transaction([
      db.post.update({ where: { id: postId }, data: { status: "REJECTED", version: { increment: 1 } } }),
      db.approval.updateMany({ where: { postId, decision: "PENDING" }, data: { decision: "REJECTED", reviewerId: ctx.user.id, comment: comment.trim(), decidedAt: new Date() } }),
    ]);
    await audit({ actorId: ctx.user.id, action: "post.reject", brandId: post.brandId, targetType: "post", targetId: postId, metadata: { title: post.title, comment } });
    await notifyUsers([post.createdById], { type: "approval.rejected", title: `${ctx.user.name} returned "${post.title}"`, body: comment.trim(), link: `/posts/${postId}`, brandId: post.brandId });
    revalidateAll();
    revalidatePath(`/posts/${postId}`);
    return { ok: true, message: "Returned to the creator with your comment." };
  });
}

export async function unschedulePost(postId: string): Promise<ActionResult> {
  return guard(async () => {
    const ctx = await getAppContext();
    const post = await loadForBrand(postId);
    await requireBrand(post.brandId, "post.edit");
    if (!["SCHEDULED", "APPROVED"].includes(post.status)) return fail("This post isn't scheduled.");
    if (post.variants.some((v) => IN_FLIGHT.includes(v.status))) return fail("A platform is publishing this right now — wait for it to finish.");
    await db.$transaction([
      db.post.update({ where: { id: postId }, data: { status: "DRAFT", version: { increment: 1 } } }),
      db.platformVariant.updateMany({ where: { postId, status: { in: ["SCHEDULED", "PAUSED", "AWAITING_RETRY"] } }, data: { status: "DRAFT" } }),
    ]);
    await audit({ actorId: ctx.user.id, action: "post.unschedule", brandId: post.brandId, targetType: "post", targetId: postId, metadata: { title: post.title } });
    revalidateAll();
    revalidatePath(`/posts/${postId}`);
    return { ok: true, message: "Moved back to drafts. Nothing will publish." };
  });
}

/** Calendar drag-and-drop (CAL-03): move to another day, keeping each variant's time of day. */
export async function reschedulePost(postId: string, newDay: string): Promise<ActionResult> {
  return guard(async () => {
    const ctx = await getAppContext();
    const post = await loadForBrand(postId);
    const brand = await requireBrand(post.brandId, "post.edit");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDay)) return fail("Invalid date.");
    if (isLocked(post.variants)) return fail("This post is publishing or due within 5 minutes, so it can't be moved.");
    const movable = post.variants.filter((v) => !FINAL_STATES.includes(v.status));
    if (movable.length === 0) return fail("This post has already published.");
    const tz = brand.timezone;
    const updates = movable.map((v) => {
      const time = utcToZonedInput(v.publishAt ?? post.scheduledAt ?? new Date(), tz).slice(11);
      return { id: v.id, at: zonedInputToUtc(`${newDay}T${time}`, tz) };
    });
    if (updates.some((u) => u.at.getTime() < Date.now() + 60_000)) return fail("That would put it in the past.");
    const newPostAt = post.scheduledAt ? zonedInputToUtc(`${newDay}T${utcToZonedInput(post.scheduledAt, tz).slice(11)}`, tz) : updates[0].at;
    const backToReview = brand.approvalRequired && ["APPROVED", "SCHEDULED"].includes(post.status); // APR-04
    await db.$transaction([
      ...updates.map((u) =>
        db.platformVariant.update({ where: { id: u.id }, data: { publishAt: u.at, ...(backToReview ? { status: "DRAFT" as const } : {}) } }),
      ),
      db.post.update({ where: { id: postId }, data: { scheduledAt: newPostAt, version: { increment: 1 }, ...(backToReview ? { status: "READY_FOR_REVIEW" as const } : {}) } }),
      ...(backToReview ? [db.approval.create({ data: { postId, requestedById: ctx.user.id } })] : []),
    ]);
    await audit({ actorId: ctx.user.id, action: "post.reschedule", brandId: post.brandId, targetType: "post", targetId: postId, metadata: { title: post.title, from: post.scheduledAt ? dayKey(post.scheduledAt, tz) : null, to: newDay } });
    if (backToReview) await notifyBrandAdmins(post.brandId, { type: "approval.requested", title: `${ctx.user.name} moved "${post.title}" — it needs re-approval`, link: `/posts/${postId}` }, ctx.user.id);
    revalidateAll();
    return { ok: true, message: backToReview ? "Moved. Because this brand needs approval, it has gone back for review." : "Rescheduled." };
  });
}

export async function duplicatePost(postId: string): Promise<ActionResult<{ id: string }>> {
  return guard<{ id: string }>(async () => {
    const ctx = await getAppContext();
    const post = await db.post.findUnique({ where: { id: postId }, include: { variants: { include: { account: true } }, media: true } });
    if (!post) return fail("That post no longer exists.");
    await requireBrand(post.brandId, "post.edit");
    const copy = await db.post.create({
      data: {
        brandId: post.brandId,
        createdById: ctx.user.id,
        title: `Copy of ${post.title}`.slice(0, 140),
        baseCaption: post.baseCaption,
        linkUrl: post.linkUrl,
        contentType: post.contentType,
        campaignId: post.campaignId,
        notes: post.notes,
        media: { create: post.media.map((m) => ({ assetId: m.assetId, position: m.position, role: m.role })) },
        variants: {
          create: post.variants
            .filter((v) => v.account.status !== "DISCONNECTED")
            .map((v) => ({ accountId: v.accountId, format: v.format, caption: v.caption, title: v.title, description: v.description, tags: v.tags, visibility: v.visibility, madeForKids: v.madeForKids })),
        },
      },
    });
    await audit({ actorId: ctx.user.id, action: "post.duplicate", brandId: post.brandId, targetType: "post", targetId: copy.id, metadata: { from: postId } });
    revalidateAll();
    return { ok: true, message: "Duplicated as a new draft.", data: { id: copy.id } };
  });
}

export async function deletePost(postId: string): Promise<ActionResult> {
  return guard(async () => {
    const ctx = await getAppContext();
    const post = await loadForBrand(postId);
    const brand = await requireBrand(post.brandId, "post.edit");
    if (post.variants.some((v) => v.status === "PUBLISHED" || IN_FLIGHT.includes(v.status))) return fail("Posts that have published can't be deleted — they're part of the record.");
    if (post.createdById !== ctx.user.id && !can(brand.role, "post.approve")) return fail("Only the creator or an admin can delete this post.");
    await db.post.delete({ where: { id: postId } });
    await audit({ actorId: ctx.user.id, action: "post.delete", brandId: post.brandId, targetType: "post", targetId: postId, metadata: { title: post.title } });
    revalidateAll();
    return { ok: true, message: "Post deleted." };
  });
}

/** One-click retry (PUB-07). The idempotency key stays the same, so a partial earlier success can't double-post. */
export async function retryVariant(variantId: string): Promise<ActionResult> {
  return guard(async () => {
    const ctx = await getAppContext();
    const v = await db.platformVariant.findUnique({ where: { id: variantId }, include: { post: true, account: true } });
    if (!v) return fail("That publish no longer exists.");
    await requireBrand(v.post.brandId, "post.edit");
    if (!["FAILED", "PAUSED"].includes(v.status)) return fail("Only failed or paused posts can be retried.");
    if (v.account.status !== "CONNECTED") return fail(`Reconnect ${v.account.displayName} first, then retry.`);
    if (v.post.status === "READY_FOR_REVIEW" || v.post.status === "REJECTED" || v.post.status === "DRAFT") return fail("This post needs to be scheduled again first.");
    await db.$transaction([
      db.platformVariant.update({ where: { id: variantId }, data: { status: "SCHEDULED", publishAt: new Date(), attempts: 0, lastError: null, lastErrorClass: null, nextAttemptAt: null } }),
      db.post.updateMany({ where: { id: v.postId, status: "COMPLETED" }, data: { status: "SCHEDULED" } }),
    ]);
    await audit({ actorId: ctx.user.id, action: "variant.retry", brandId: v.post.brandId, targetType: "post", targetId: v.postId, metadata: { platform: v.account.platform } });
    await runPublisher("retry");
    revalidateAll();
    revalidatePath(`/posts/${v.postId}`);
    const after = await db.platformVariant.findUnique({ where: { id: variantId }, select: { status: true, lastError: true } });
    if (after?.status === "PUBLISHED" || after?.status === "SUBMITTED") return { ok: true, message: "Retried — it went through." };
    if (after?.status === "FAILED") return fail(`Retried, but it failed again: ${after.lastError}`);
    return { ok: true, message: "Retry queued." };
  });
}

export async function cancelVariant(variantId: string): Promise<ActionResult> {
  return guard(async () => {
    const ctx = await getAppContext();
    const v = await db.platformVariant.findUnique({ where: { id: variantId }, include: { post: true, account: true } });
    if (!v) return fail("That publish no longer exists.");
    await requireBrand(v.post.brandId, "post.edit");
    if (FINAL_STATES.includes(v.status) || IN_FLIGHT.includes(v.status)) return fail("This can't be cancelled now.");
    await db.platformVariant.update({ where: { id: variantId }, data: { status: "CANCELLED" } });
    await completeIfDone(v.postId);
    await audit({ actorId: ctx.user.id, action: "variant.cancel", brandId: v.post.brandId, targetType: "post", targetId: v.postId, metadata: { platform: v.account.platform } });
    revalidateAll();
    revalidatePath(`/posts/${v.postId}`);
    return { ok: true, message: `Cancelled for ${PLATFORMS[v.account.platform].label}.` };
  });
}
