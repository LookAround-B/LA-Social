import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { randomToken } from "@/lib/crypto";
import { appUrl } from "@/lib/platform-api";
import { parseSignedRequest } from "@/lib/platform-api/meta";
import { markNeedsReconnection } from "@/lib/publishing/engine";

// Meta's data-deletion callback (PRD §14.2). All we hold about the person is
// their app-scoped id and the tokens they granted; both are deleted here.
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const userId = parseSignedRequest(String(form?.get("signed_request") ?? ""));
  if (!userId) return NextResponse.json({ error: "Bad signature" }, { status: 400 });
  const code = randomToken(9);
  const accounts = await db.socialAccount.findMany({ where: { authorisedBy: userId, platform: { in: ["FACEBOOK", "INSTAGRAM"] }, isSimulated: false } });
  for (const a of accounts) {
    await db.tokenSecret.deleteMany({ where: { accountId: a.id } });
    if (a.status === "CONNECTED") await markNeedsReconnection(a.id, "The person who connected this account asked Facebook to delete their data.");
    await db.socialAccount.update({ where: { id: a.id }, data: { authorisedBy: null } });
  }
  await audit({ actorId: null, action: "account.data_deletion", metadata: { code, accounts: accounts.length } });
  return NextResponse.json({ url: `${appUrl()}/api/meta/data-deletion?code=${code}`, confirmation_code: code });
}

export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code") ?? "";
  const done = code ? await db.auditEvent.findFirst({ where: { action: "account.data_deletion", metadata: { path: ["code"], equals: code } } }) : null;
  return new Response(done ? `Deletion request ${code} was completed on ${done.at.toISOString().slice(0, 10)}. No Facebook data is held for you.` : "Unknown deletion request.", {
    status: done ? 200 : 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
