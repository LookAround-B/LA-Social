import { NextResponse } from "next/server";
import { runPublisher } from "@/lib/publishing/engine";

// Called every minute by the schedule in vercel.json (needs the Pro plan —
// Hobby only allows daily crons). Vercel sends `Authorization: Bearer
// <CRON_SECRET>`; anything else is refused so the endpoint can't be poked
// from outside. Safe to call more often or concurrently: every publish is
// claimed with compare-and-set first.
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const summary = await runPublisher("cron");
  return NextResponse.json({ ok: true, summary });
}
