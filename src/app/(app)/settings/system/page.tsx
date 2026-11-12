import { redirect } from "next/navigation";
import { CheckCircle2, CircleDashed, Play } from "lucide-react";
import type { VariantStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { requestNow } from "@/lib/request-time";
import { can, getAppContext } from "@/lib/access";
import { VARIANT_STATUS } from "@/lib/status";
import { fmtDateTime, timeAgo } from "@/lib/time";
import { Notice, PageHeader, Pill, StatusPill } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { runPublisherNow } from "@/actions/admin";

export const metadata = { title: "System health" };

// External services the app needs, and whether each one is configured here.
// How to get the platform apps and the AI key: docs/LookAround-Social-External-Requirements.pdf.
const SERVICES: { name: string; vars: string[]; phase: string; note: string }[] = [
  { name: "PostgreSQL database", vars: ["DATABASE_URL"], phase: "Now", note: "Neon via the Vercel Marketplace in production." },
  { name: "Session & token encryption key", vars: ["TOKEN_ENCRYPTION_KEY"], phase: "Now", note: "Encrypts platform OAuth tokens at rest." },
  { name: "Cron secret", vars: ["CRON_SECRET"], phase: "Now", note: "Protects /api/cron/publish." },
  { name: "Vercel Blob (media storage)", vars: ["BLOB_READ_WRITE_TOKEN"], phase: "Now", note: "Without it, uploads go to a local folder (dev only)." },
  { name: "Meta app (Instagram + Facebook)", vars: ["META_APP_ID", "META_APP_SECRET"], phase: "Phase 0 → 3", note: "Needs business verification and app review." },
  { name: "LinkedIn app", vars: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"], phase: "Phase 0 → 3", note: "Needs Community Management API approval." },
  { name: "Google Cloud project (YouTube)", vars: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], phase: "Phase 0 → 3", note: "OAuth verification + YouTube API audit." },
  { name: "Email provider", vars: ["RESEND_API_KEY"], phase: "Phase 2–3", note: "Failure and reconnection emails (NTF-04)." },
  { name: "AI provider", vars: ["AI_GATEWAY_API_KEY"], phase: "Phase 2 or 5", note: "Caption assistant (AI-01…AI-09)." },
];

const QUEUE_STATES: VariantStatus[] = ["SCHEDULED", "QUEUED", "PUBLISHING", "SUBMITTED", "AWAITING_RETRY", "PAUSED", "FAILED"];

export default async function SystemPage() {
  const ctx = await getAppContext();
  if (!can(ctx.topRole, "system.view")) redirect("/");
  const now = requestNow();
  const dayAgo = new Date(now - 86_400_000);
  const [runs, counts, published24, failed24, reconnect] = await Promise.all([
    db.jobRun.findMany({ where: { job: "publisher" }, orderBy: { startedAt: "desc" }, take: 12 }),
    Promise.all(QUEUE_STATES.map((s) => db.platformVariant.count({ where: { status: s } }))),
    db.platformVariant.count({ where: { status: "PUBLISHED", publishedAt: { gte: dayAgo } } }),
    db.publishLog.count({ where: { outcome: "error", startedAt: { gte: dayAgo } } }),
    db.socialAccount.count({ where: { status: "NEEDS_RECONNECTION" } }),
  ]);
  const last = runs[0];
  const stale = !last || now - last.startedAt.getTime() > 5 * 60_000;
  const attempts24 = published24 + failed24;

  return (
    <>
      <PageHeader
        title="System health"
        subtitle="Is the publisher running, what's in the queue, and which outside services are connected."
        actions={
          ctx.user.isSuperAdmin && (
            <ActionButton action={runPublisherNow} className="btn btn-primary">
              <Play size={15} /> Run publisher now
            </ActionButton>
          )
        }
      />
      {stale && (
        <div className="mb-[18px]">
          <Notice tone="amber" title={last ? `The publisher last ran ${timeAgo(last.startedAt)}` : "The publisher hasn't run yet"}>
            In production, Vercel calls <code>/api/cron/publish</code> every minute. Locally, nothing calls it — use <strong>Run publisher now</strong>, or retry a post from its page.
          </Notice>
        </div>
      )}
      <div className="grid grid-cols-1 gap-[18px] sm:grid-cols-2 xl:grid-cols-4">
        <div className="card card-pad">
          <div className="text-[12.5px] text-ink-2">Last publisher run</div>
          <div className="mt-2 text-[22px] font-bold tracking-[-0.6px]">{last ? timeAgo(last.startedAt) : "Never"}</div>
          <div className="mt-1 text-[12px]">{last ? (last.ok ? <span className="text-success">Finished cleanly</span> : <span className="text-danger">Errored</span>) : <span className="text-muted">—</span>}</div>
        </div>
        <div className="card card-pad">
          <div className="text-[12.5px] text-ink-2">Publish success · 24h</div>
          <div className="mt-2 text-[22px] font-bold tracking-[-0.6px]">{attempts24 ? `${Math.round((published24 / attempts24) * 100)}%` : "—"}</div>
          <div className="mt-1 text-[12px] text-muted">{published24} published · {failed24} failed attempts</div>
        </div>
        <div className="card card-pad">
          <div className="text-[12.5px] text-ink-2">In the queue</div>
          <div className="mt-2 text-[22px] font-bold tracking-[-0.6px]">{counts[0] + counts[1] + counts[2] + counts[3] + counts[4]}</div>
          <div className="mt-1 text-[12px] text-muted">scheduled, queued or in flight</div>
        </div>
        <div className="card card-pad">
          <div className="text-[12.5px] text-ink-2">Accounts to reconnect</div>
          <div className={`mt-2 text-[22px] font-bold tracking-[-0.6px] ${reconnect ? "text-danger" : ""}`}>{reconnect}</div>
          <div className="mt-1 text-[12px] text-muted">their posts are paused</div>
        </div>
      </div>

      <div className="mt-[18px] grid grid-cols-1 gap-[18px] xl:grid-cols-2">
        <section className="card card-pad">
          <h2 className="mb-3 text-[16px] font-bold">Queue by state</h2>
          <div className="space-y-2">
            {QUEUE_STATES.map((s, i) => (
              <div key={s} className="flex items-center justify-between text-[13px]">
                <StatusPill status={VARIANT_STATUS[s]} />
                <span className="font-semibold">{counts[i]}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="card card-pad">
          <h2 className="mb-3 text-[16px] font-bold">Recent runs</h2>
          {runs.length === 0 ? (
            <p className="text-[13px] text-muted">No runs yet.</p>
          ) : (
            <ul className="space-y-1.5 font-mono text-[11.5px]">
              {runs.map((r) => {
                const s = (r.summary ?? {}) as Record<string, unknown>;
                return (
                  <li key={r.id} className="flex flex-wrap gap-x-2 text-ink-2">
                    <span className={r.ok ? "text-success" : "text-danger"}>{r.ok ? "✓" : "✕"}</span>
                    <span>{fmtDateTime(r.startedAt)}</span>
                    <span className="text-muted">{String(s.trigger ?? "")}</span>
                    <span>
                      pub {String(s.published ?? 0)} · retry {String(s.retrying ?? 0)} · fail {String(s.failed ?? 0)} · paused {String(s.paused ?? 0)}
                    </span>
                    {typeof s.error === "string" && <span className="text-danger">{s.error}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <section className="card mt-[18px] overflow-hidden">
        <div className="px-6 pb-2 pt-5">
          <h2 className="text-[16px] font-bold">Outside services</h2>
          <p className="text-[12.5px] text-muted">Configured through environment variables. Values are never shown.</p>
        </div>
        {SERVICES.map((s) => {
          const ok = s.vars.every((v) => !!process.env[v]);
          return (
            <div key={s.name} className="list-row flex flex-wrap items-center gap-3 px-6 py-3">
              {ok ? <CheckCircle2 size={17} className="text-success" /> : <CircleDashed size={17} className="text-muted" />}
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold">{s.name}</div>
                <div className="text-[12px] text-muted">
                  {s.note} <span className="font-mono">{s.vars.join(", ")}</span>
                </div>
              </div>
              <Pill tone="slate" dot={false}>{s.phase}</Pill>
              {ok ? <Pill tone="green">Configured</Pill> : <Pill tone="amber">Not set</Pill>}
            </div>
          );
        })}
      </section>
    </>
  );
}
