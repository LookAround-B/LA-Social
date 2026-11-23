import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { notifyBrandAdmins } from "@/lib/notify";
import { PLATFORMS } from "@/lib/platforms";
import { PlatformError } from "@/lib/platform-api/http";
import { markNeedsReconnection } from "@/lib/publishing/engine";
import { accessToken, canRefresh } from "@/lib/tokens";

// Daily: renew sign-ins before they run out, warn admins about the ones that
// can't be renewed automatically (ACC-04), and drop unfinished sign-ins.
export const maxDuration = 300;

const DAY = 86_400_000;
const WARN_ON_DAYS = [10, 3, 1];

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const dropped = await db.pendingConnection.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const summary = { renewed: 0, warned: 0, lapsed: 0, dropped: dropped.count };
  const soon = new Date(Date.now() + 11 * DAY);
  const accounts = await db.socialAccount.findMany({
    where: { isSimulated: false, status: "CONNECTED", OR: [{ tokenExpiresAt: { lt: soon } }, { secret: { accessExpiresAt: { lt: soon } } }] },
  });
  for (const a of accounts) {
    try {
      if (await canRefresh(a.id)) {
        await accessToken(a, true);
        summary.renewed++;
      } else if (a.tokenExpiresAt && a.tokenExpiresAt.getTime() < Date.now()) {
        throw new PlatformError("AUTH", "The sign-in for this account has expired.");
      }
    } catch (err) {
      if (!(err instanceof PlatformError)) throw err;
      if (err.errorClass === "AUTH") {
        await markNeedsReconnection(a.id, err.message);
        summary.lapsed++;
      }
      continue;
    }
    const days = a.tokenExpiresAt ? Math.ceil((a.tokenExpiresAt.getTime() - Date.now()) / DAY) : null;
    if (days !== null && WARN_ON_DAYS.includes(days)) {
      await notifyBrandAdmins(a.brandId, {
        type: "account.reconnect",
        title: `${PLATFORMS[a.platform].label} sign-in for "${a.displayName}" runs out in ${days} day${days === 1 ? "" : "s"}`,
        body: "Reconnect it now so nothing scheduled is held up.",
        link: "/accounts",
      });
      summary.warned++;
    }
  }
  return NextResponse.json({ ok: true, summary });
}
