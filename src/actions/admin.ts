"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { AccessError, ROLE_RANK, can, getAppContext, type AppContext } from "@/lib/access";
import { hashPassword, revokeAllSessions } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { randomToken } from "@/lib/crypto";
import { runPublisher } from "@/lib/publishing/engine";
import type { ActionResult } from "./posts";

async function safely<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AccessError) return { ok: false, error: err.message };
    if (err instanceof z.ZodError) return { ok: false, error: err.issues[0]?.message ?? "Check the form." };
    console.error(err);
    return { ok: false, error: "That didn't work. Try again." };
  }
}

function requireSuper(ctx: AppContext) {
  if (!ctx.user.isSuperAdmin) throw new AccessError("Only a Super Admin can do that.");
}

/** Admin rights over an organisation: Super Admin, or an org-wide ADMIN membership. */
async function requireOrgAdmin(ctx: AppContext, orgId: string) {
  if (ctx.user.isSuperAdmin) return;
  const m = await db.membership.findFirst({ where: { userId: ctx.user.id, orgId, brandId: null, role: "ADMIN" } });
  if (!m) throw new AccessError("You need to be an Admin of the whole organisation to do that.");
}

function brandAdmin(ctx: AppContext, brandId: string) {
  const b = ctx.brands.find((x) => x.id === brandId);
  if (!b || !can(b.role, "brand.manage")) throw new AccessError("You need to be an Admin of that brand.");
  return b;
}

// ─── Organisations and brands ─────────────────────────────────────────────

export async function createOrganisation(name: string, description: string): Promise<ActionResult> {
  return safely(async () => {
    const ctx = await getAppContext();
    requireSuper(ctx);
    const clean = z.string().trim().min(2, "Name the organisation.").max(80).parse(name);
    const org = await db.organisation.create({ data: { name: clean, description: description.trim() || null } });
    await audit({ actorId: ctx.user.id, action: "org.create", orgId: org.id, targetType: "org", targetId: org.id, metadata: { name: clean } });
    revalidatePath("/settings/brands");
    return { ok: true, message: `Created ${clean}.` };
  });
}

const BrandInput = z.object({
  name: z.string().trim().min(1, "Name the brand.").max(60),
  description: z.string().trim().max(500),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour."),
  timezone: z.string().min(1),
  approvalRequired: z.boolean(),
  allowSelfApproval: z.boolean(),
  defaultHashtags: z.string().max(500),
  guidelines: z.string().max(10_000),
});
export type BrandInputT = z.infer<typeof BrandInput>;

function hashtags(raw: string) {
  return raw
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => (t.startsWith("#") ? t : `#${t}`))
    .slice(0, 30);
}

export async function createBrand(orgId: string, raw: BrandInputT): Promise<ActionResult> {
  return safely(async () => {
    const ctx = await getAppContext();
    await requireOrgAdmin(ctx, orgId);
    const input = BrandInput.parse(raw);
    const brand = await db.brand.create({
      data: { orgId, ...input, description: input.description || null, guidelines: input.guidelines || null, defaultHashtags: hashtags(input.defaultHashtags) },
    });
    await audit({ actorId: ctx.user.id, action: "brand.create", orgId, brandId: brand.id, targetType: "brand", targetId: brand.id, metadata: { name: brand.name } });
    revalidatePath("/", "layout");
    return { ok: true, message: `${brand.name} created.` };
  });
}

export async function updateBrand(brandId: string, raw: BrandInputT): Promise<ActionResult> {
  return safely(async () => {
    const ctx = await getAppContext();
    const b = brandAdmin(ctx, brandId);
    const input = BrandInput.parse(raw);
    await db.brand.update({
      where: { id: brandId },
      data: { ...input, description: input.description || null, guidelines: input.guidelines || null, defaultHashtags: hashtags(input.defaultHashtags) },
    });
    await audit({ actorId: ctx.user.id, action: "brand.update", orgId: b.orgId, brandId, targetType: "brand", targetId: brandId, metadata: { name: input.name, approvalRequired: input.approvalRequired } });
    revalidatePath("/", "layout");
    return { ok: true, message: "Brand saved." };
  });
}

/** ORG-06: archiving stops publishing but keeps history, analytics and audit. */
export async function archiveBrand(brandId: string): Promise<ActionResult> {
  return safely(async () => {
    const ctx = await getAppContext();
    const b = brandAdmin(ctx, brandId);
    await requireOrgAdmin(ctx, b.orgId);
    const paused = await db.platformVariant.updateMany({
      where: { post: { brandId }, status: { in: ["SCHEDULED", "QUEUED", "AWAITING_RETRY"] } },
      data: { status: "PAUSED", lastError: "The brand was archived." },
    });
    await db.brand.update({ where: { id: brandId }, data: { status: "ARCHIVED" } });
    await audit({ actorId: ctx.user.id, action: "brand.archive", orgId: b.orgId, brandId, targetType: "brand", targetId: brandId, metadata: { name: b.name, paused: paused.count } });
    revalidatePath("/", "layout");
    return { ok: true, message: `${b.name} archived.${paused.count ? ` ${paused.count} scheduled publish${paused.count === 1 ? " was" : "es were"} paused.` : ""}` };
  });
}

// ─── Users and roles ──────────────────────────────────────────────────────

const Scope = z.object({ orgId: z.string().min(1), brandId: z.string().nullable() });

/** Can the actor grant `role` on this scope? Never more than they hold themselves. */
async function requireGrant(ctx: AppContext, scope: z.infer<typeof Scope>, role: Role) {
  if (ctx.user.isSuperAdmin) return;
  if (scope.brandId) {
    const b = brandAdmin(ctx, scope.brandId);
    if (b.orgId !== scope.orgId) throw new AccessError("That brand isn't in that organisation.");
    if (ROLE_RANK[role] > ROLE_RANK[b.role]) throw new AccessError("You can't grant a role higher than your own.");
  } else {
    await requireOrgAdmin(ctx, scope.orgId);
  }
}

const InviteInput = z.object({
  name: z.string().trim().min(1, "Enter their name.").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  role: z.enum(["ADMIN", "CONTENT_MANAGER", "VIEWER"]),
  scope: Scope,
});

/** AUTH-04. No email service yet, so the temporary password is shown once to the admin to pass on. */
export async function inviteUser(raw: z.infer<typeof InviteInput>): Promise<ActionResult<{ tempPassword: string | null }>> {
  return safely<{ tempPassword: string | null }>(async () => {
    const ctx = await getAppContext();
    const input = InviteInput.parse(raw);
    await requireGrant(ctx, input.scope, input.role);
    let user = await db.user.findUnique({ where: { email: input.email } });
    let tempPassword: string | null = null;
    if (!user) {
      tempPassword = randomToken(9);
      user = await db.user.create({ data: { name: input.name, email: input.email, status: "INVITED", passwordHash: await hashPassword(tempPassword) } });
    }
    const existing = await db.membership.findFirst({ where: { userId: user.id, orgId: input.scope.orgId, brandId: input.scope.brandId } });
    if (existing) await db.membership.update({ where: { id: existing.id }, data: { role: input.role } });
    else await db.membership.create({ data: { userId: user.id, orgId: input.scope.orgId, brandId: input.scope.brandId, role: input.role } });
    await audit({ actorId: ctx.user.id, action: "user.invite", orgId: input.scope.orgId, brandId: input.scope.brandId, targetType: "user", targetId: user.id, metadata: { email: input.email, role: input.role } });
    revalidatePath("/settings/users");
    return {
      ok: true,
      message: tempPassword ? `${input.name} added. Share the temporary password with them securely — it won't be shown again.` : `${input.name} already had an account — access updated.`,
      data: { tempPassword },
    };
  });
}

export async function setMembershipRole(membershipId: string, role: Role): Promise<ActionResult> {
  return safely(async () => {
    const ctx = await getAppContext();
    const m = await db.membership.findUnique({ where: { id: membershipId } });
    if (!m) return { ok: false, error: "That access no longer exists." };
    await requireGrant(ctx, { orgId: m.orgId, brandId: m.brandId }, ROLE_RANK[role] > ROLE_RANK[m.role] ? role : m.role);
    if (m.userId === ctx.user.id && !ctx.user.isSuperAdmin) return { ok: false, error: "You can't change your own role." };
    await db.membership.update({ where: { id: membershipId }, data: { role } });
    // Privilege changes end existing sessions (PRD §14.1).
    await revokeAllSessions(m.userId);
    await audit({ actorId: ctx.user.id, action: "user.role", orgId: m.orgId, brandId: m.brandId, targetType: "user", targetId: m.userId, metadata: { from: m.role, to: role } });
    revalidatePath("/settings/users");
    return { ok: true, message: "Role updated. They'll need to sign in again." };
  });
}

export async function removeMembership(membershipId: string): Promise<ActionResult> {
  return safely(async () => {
    const ctx = await getAppContext();
    const m = await db.membership.findUnique({ where: { id: membershipId } });
    if (!m) return { ok: false, error: "That access no longer exists." };
    await requireGrant(ctx, { orgId: m.orgId, brandId: m.brandId }, m.role);
    if (m.userId === ctx.user.id) return { ok: false, error: "You can't remove your own access." };
    await db.membership.delete({ where: { id: membershipId } });
    await revokeAllSessions(m.userId);
    await audit({ actorId: ctx.user.id, action: "user.role", orgId: m.orgId, brandId: m.brandId, targetType: "user", targetId: m.userId, metadata: { from: m.role, to: "none" } });
    revalidatePath("/settings/users");
    return { ok: true, message: "Access removed." };
  });
}

/** Admins can only act on people whose access sits entirely inside what they administer. */
async function requireManageUser(ctx: AppContext, userId: string) {
  if (userId === ctx.user.id) throw new AccessError("You can't do that to your own account.");
  const target = await db.user.findUnique({ where: { id: userId }, include: { memberships: true } });
  if (!target) throw new AccessError("That user no longer exists.");
  if (ctx.user.isSuperAdmin) return target;
  if (target.isSuperAdmin) throw new AccessError("Only a Super Admin can change another Super Admin.");
  for (const m of target.memberships) await requireGrant(ctx, { orgId: m.orgId, brandId: m.brandId }, m.role);
  return target;
}

export async function setUserActive(userId: string, active: boolean): Promise<ActionResult> {
  return safely(async () => {
    const ctx = await getAppContext();
    const target = await requireManageUser(ctx, userId);
    await db.user.update({ where: { id: userId }, data: { status: active ? "ACTIVE" : "DEACTIVATED" } });
    if (!active) await revokeAllSessions(userId); // AUTH-02: revoke instantly
    await audit({ actorId: ctx.user.id, action: active ? "user.reactivate" : "user.deactivate", targetType: "user", targetId: userId, metadata: { email: target.email } });
    revalidatePath("/settings/users");
    return { ok: true, message: active ? `${target.name} can sign in again.` : `${target.name} is deactivated and signed out everywhere.` };
  });
}

export async function resetPassword(userId: string): Promise<ActionResult<{ tempPassword: string }>> {
  return safely<{ tempPassword: string }>(async () => {
    const ctx = await getAppContext();
    const target = await requireManageUser(ctx, userId);
    const tempPassword = randomToken(9);
    await db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(tempPassword) } });
    await revokeAllSessions(userId);
    await audit({ actorId: ctx.user.id, action: "user.reset_password", targetType: "user", targetId: userId, metadata: { email: target.email } });
    return { ok: true, message: `New temporary password for ${target.name}. Share it securely — it won't be shown again.`, data: { tempPassword } };
  });
}

// ─── Publisher ────────────────────────────────────────────────────────────

export async function runPublisherNow(): Promise<ActionResult> {
  return safely(async () => {
    const ctx = await getAppContext();
    requireSuper(ctx);
    const s = await runPublisher("manual");
    await audit({ actorId: ctx.user.id, action: "publisher.run", metadata: s });
    revalidatePath("/settings/system");
    return { ok: true, message: `Publisher ran: ${s.published} published, ${s.retrying} retrying, ${s.failed} failed, ${s.paused} paused.` };
  });
}
