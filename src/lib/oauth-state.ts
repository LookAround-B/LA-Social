import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { decryptSecret, encryptSecret, randomToken } from "./crypto";
import type { ProviderId } from "./platform-api/types";

// Ties the trip out to a platform and back to one person, brand and browser,
// so a sign-in started elsewhere can't be slipped in (CSRF).

const COOKIE = "las_oauth";
const LIFETIME_SEC = 10 * 60;

type Trip = { state: string; provider: ProviderId; brandId: string; userId: string; expires: number };

/** Call from a Server Action. Returns the state to send to the platform. */
export async function beginTrip(t: Pick<Trip, "provider" | "brandId" | "userId">): Promise<string> {
  const state = randomToken(24);
  const sealed = encryptSecret(JSON.stringify({ ...t, state, expires: Date.now() + LIFETIME_SEC * 1000 } satisfies Trip));
  (await cookies()).set(COOKIE, sealed, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/oauth", maxAge: LIFETIME_SEC });
  return state;
}

/** Call from the callback. Single use: the cookie is cleared whatever happens. */
export async function endTrip(provider: ProviderId, state: string | null, userId: string): Promise<Trip | null> {
  const jar = await cookies();
  const sealed = jar.get(COOKIE)?.value;
  jar.set(COOKIE, "", { path: "/api/oauth", maxAge: 0 });
  if (!sealed || !state) return null;
  let trip: Trip;
  try {
    trip = JSON.parse(decryptSecret(sealed)) as Trip;
  } catch {
    return null;
  }
  const a = Buffer.from(trip.state);
  const b = Buffer.from(state);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return trip.provider === provider && trip.userId === userId && trip.expires > Date.now() ? trip : null;
}
