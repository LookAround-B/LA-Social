import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { parseSignedRequest } from "@/lib/platform-api/meta";
import { markNeedsReconnection } from "@/lib/publishing/engine";

// Meta calls this when someone removes our app from their account (PRD §14.2):
// their tokens are deleted and the accounts they connected stop publishing.
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const userId = parseSignedRequest(String(form?.get("signed_request") ?? ""));
  if (!userId) return NextResponse.json({ error: "Bad signature" }, { status: 400 });
  const accounts = await db.socialAccount.findMany({ where: { authorisedBy: userId, platform: { in: ["FACEBOOK", "INSTAGRAM"] }, isSimulated: false, status: "CONNECTED" } });
  for (const a of accounts) {
    await db.tokenSecret.deleteMany({ where: { accountId: a.id } });
    await markNeedsReconnection(a.id, "The person who connected this account removed our access on Facebook.");
  }
  return NextResponse.json({ ok: true });
}
