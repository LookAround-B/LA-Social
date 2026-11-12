import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import bcrypt from "bcryptjs";
import { db } from "./db";
import { randomToken, sha256 } from "./crypto";

// Server-side sessions (AUTH-01, AUTH-02). The cookie holds a random token;
// the database holds only its SHA-256, so a leaked DB can't be replayed.

export const SESSION_COOKIE = "las_session";
const IDLE_TIMEOUT_MS = 12 * 60 * 60 * 1000; // signed out after 12h of inactivity
const ABSOLUTE_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000; // and always after 7 days
const TOUCH_EVERY_MS = 5 * 60 * 1000;

export async function hashPassword(plain: string) {
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(plain: string, hash: string) {
  return bcrypt.compare(plain, hash);
}

/** Call only from a Server Action or Route Handler (it sets a cookie). */
export async function startSession(userId: string) {
  const token = randomToken();
  const ua = (await headers()).get("user-agent")?.slice(0, 300) ?? null;
  await db.session.create({
    data: { userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + ABSOLUTE_TIMEOUT_MS), userAgent: ua },
  });
  await db.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ABSOLUTE_TIMEOUT_MS / 1000,
  });
}

/** Call only from a Server Action or Route Handler. */
export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.session.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
  jar.delete(SESSION_COOKIE);
}

export async function revokeAllSessions(userId: string) {
  await db.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  isSuperAdmin: boolean;
  lastBrandId: string | null;
};

/** The signed-in user, or null. Cached for the duration of one request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: { select: { id: true, name: true, email: true, isSuperAdmin: true, lastBrandId: true, status: true } } },
  });
  const now = Date.now();
  if (
    !session ||
    session.revokedAt ||
    session.expiresAt.getTime() < now ||
    now - session.lastSeenAt.getTime() > IDLE_TIMEOUT_MS ||
    session.user.status !== "ACTIVE"
  ) {
    return null;
  }
  if (now - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await db.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
  }
  const { id, name, email, isSuperAdmin, lastBrandId } = session.user;
  return { id, name, email, isSuperAdmin, lastBrandId };
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}
