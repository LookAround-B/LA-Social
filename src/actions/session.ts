"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { endSession, getSessionUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { ALL_BRANDS, BRAND_COOKIE, getAppContext } from "@/lib/access";

export async function signOut() {
  const user = await getSessionUser();
  await endSession();
  if (user) await audit({ actorId: user.id, action: "auth.sign_out" });
  redirect("/login");
}

/** Global brand switcher (ORG-04): remembered per user and per browser. */
export async function switchBrand(brandId: string) {
  const ctx = await getAppContext();
  if (brandId !== ALL_BRANDS && !ctx.brands.some((b) => b.id === brandId)) return;
  (await cookies()).set(BRAND_COOKIE, brandId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  await db.user.update({ where: { id: ctx.user.id }, data: { lastBrandId: brandId === ALL_BRANDS ? null : brandId } });
  revalidatePath("/", "layout");
}

export async function setTheme(theme: "light" | "dark") {
  (await cookies()).set("las_theme", theme, { sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
}
