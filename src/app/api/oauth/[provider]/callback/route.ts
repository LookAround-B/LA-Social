import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { AccessError, requireBrand } from "@/lib/access";
import { db } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { endTrip } from "@/lib/oauth-state";
import { PROVIDERS, appUrl, isProvider, redirectUri } from "@/lib/platform-api";
import { PlatformError } from "@/lib/platform-api/http";

// Where Meta, LinkedIn and Google send people back after they agree. Nothing
// is connected yet: the tokens are sealed for a few minutes while the admin
// picks which accounts belong to the brand.
const CHOICE_MS = 15 * 60_000;

export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const back = (message: string) => NextResponse.redirect(`${appUrl()}/accounts?${new URLSearchParams({ connect_error: message })}`);
  if (!isProvider(provider)) return new NextResponse("Not found", { status: 404 });
  const label = PROVIDERS[provider].label;

  const user = await getSessionUser();
  if (!user) return NextResponse.redirect(`${appUrl()}/login?next=/accounts`);
  const q = request.nextUrl.searchParams;
  const trip = await endTrip(provider, q.get("state"), user.id);
  if (!trip) return back(`The ${label} sign-in couldn't be matched to this browser, or took too long. Start again from here.`);
  if (q.get("error")) {
    const cancelled = /access_denied|user_cancelled/.test(q.get("error")!);
    return back(cancelled ? `The ${label} sign-in was cancelled. Nothing was connected.` : `${label} refused: ${(q.get("error_description") ?? q.get("error"))!.slice(0, 240)}`);
  }
  const code = q.get("code");
  if (!code) return back(`${label} didn't return a sign-in code. Try again.`);

  try {
    await requireBrand(trip.brandId, "account.manage");
    const connection = await PROVIDERS[provider].complete({ code, redirectUri: redirectUri(provider) });
    if (!connection.targets.length) {
      return back(`Signed in to ${label}, but found nothing you can publish to. ${connection.notes.join(" ")}`.trim().slice(0, 400));
    }
    const pending = await db.pendingConnection.create({
      data: { userId: user.id, brandId: trip.brandId, provider, sealed: encryptSecret(JSON.stringify(connection)), expiresAt: new Date(Date.now() + CHOICE_MS) },
    });
    return NextResponse.redirect(`${appUrl()}/accounts/connect/${pending.id}`);
  } catch (err) {
    if (err instanceof AccessError) return back(err.message);
    if (err instanceof PlatformError) {
      console.error(`oauth ${provider}`, err.errorClass, err.raw);
      return back(`${label}: ${err.message}`.slice(0, 300));
    }
    console.error(`oauth ${provider}`, err);
    return back(`Something went wrong finishing the ${label} sign-in. Nothing was connected.`);
  }
}
