"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { startSession, verifyPassword } from "@/lib/auth";
import { audit } from "@/lib/audit";

export type SignInState = { error?: string; email?: string };

const MAX_FAILURES = 8;
const WINDOW_MS = 15 * 60_000;

export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "/");
  if (!email || !password) return { error: "Enter your email and password.", email };

  // Basic brute-force protection (PRD §14.1): too many recent failures locks the email for a while.
  const failures = await db.auditEvent.count({
    where: { action: "auth.sign_in_failed", at: { gte: new Date(Date.now() - WINDOW_MS) }, metadata: { path: ["email"], equals: email } },
  });
  if (failures >= MAX_FAILURES) return { error: "Too many attempts. Wait 15 minutes and try again.", email };

  const user = await db.user.findUnique({ where: { email } });
  const ok = !!user?.passwordHash && user.status !== "DEACTIVATED" && (await verifyPassword(password, user.passwordHash));
  if (!user || !ok) {
    await audit({ actorId: user?.id ?? null, action: "auth.sign_in_failed", metadata: { email } });
    return { error: "That email and password don't match.", email };
  }

  if (user.status === "INVITED") await db.user.update({ where: { id: user.id }, data: { status: "ACTIVE" } });
  await startSession(user.id);
  await audit({ actorId: user.id, action: "auth.sign_in" });
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}
