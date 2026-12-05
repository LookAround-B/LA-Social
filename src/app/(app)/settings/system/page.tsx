import { redirect } from "next/navigation";
import { AppIcon } from "@/components/app-icon";
import { Card } from "@astryxdesign/core/Card";
import { Code } from "@astryxdesign/core/Code";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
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
  { name: "Meta app (Instagram + Facebook)", vars: ["META_APP_ID", "META_APP_SECRET"], phase: "Phase 0 → 3", note: "Instagram and Facebook sign-in and publishing." },
  { name: "LinkedIn app", vars: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"], phase: "Phase 0 → 3", note: "Company-page sign-in and publishing." },
  { name: "Google Cloud project (YouTube)", vars: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], phase: "Phase 0 → 3", note: "YouTube sign-in and uploads." },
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

  const tile = (label: string, value: React.ReactNode, note: React.ReactNode) => (
    <Card>
      <VStack gap={1}>
        <Text color="secondary">{label}</Text>
        <Text type="display-3" weight="bold">
          {value}
        </Text>
        <Text type="supporting">{note}</Text>
      </VStack>
    </Card>
  );

  return (
    <VStack gap={6}>
      <PageHeader
        title="System health"
        subtitle="Is the publisher running, what's in the queue, and which outside services are connected."
        actions={ctx.user.isSuperAdmin && <ActionButton action={runPublisherNow} variant="primary" label="Run publisher now" icon={<AppIcon name="Play" size="sm" />} />}
      />
      {stale && (
        <Notice tone="amber" title={last ? `The publisher last ran ${timeAgo(last.startedAt)}` : "The publisher hasn't run yet"}>
          In production, Vercel calls <Code>/api/cron/publish</Code> every minute. Locally, nothing calls it — use <strong>Run publisher now</strong>, or retry a post from its page.
        </Notice>
      )}
      <Grid columns={{ minWidth: 220, max: 4 }} gap={4}>
        {tile(
          "Last publisher run",
          last ? timeAgo(last.startedAt) : "Never",
          last ? (
            <HStack as="span" gap={1} align="center">
              <AppIcon name={last.ok ? "CheckCircle2" : "XCircle"} size="sm" color={last.ok ? "success" : "error"} />
              {last.ok ? "Finished cleanly" : "Errored"}
            </HStack>
          ) : (
            "—"
          ),
        )}
        {tile("Publish success · 24h", attempts24 ? `${Math.round((published24 / attempts24) * 100)}%` : "—", `${published24} published · ${failed24} failed attempts`)}
        {tile("In the queue", counts[0] + counts[1] + counts[2] + counts[3] + counts[4], "scheduled, queued or in flight")}
        {tile("Accounts to reconnect", reconnect, "their posts are paused")}
      </Grid>

      <Grid columns={{ minWidth: 420, max: 2 }} gap={4}>
        <Card>
          <VStack gap={3}>
            <Heading level={2}>Queue by state</Heading>
            <List density="compact" edge="flush">
              {QUEUE_STATES.map((s, i) => (
                <ListItem key={s} label={<StatusPill status={VARIANT_STATUS[s]} />} endContent={<Text weight="semibold">{counts[i]}</Text>} />
              ))}
            </List>
          </VStack>
        </Card>
        <Card>
          <VStack gap={3}>
            <Heading level={2}>Recent runs</Heading>
            {runs.length === 0 ? (
              <Text color="secondary">No runs yet.</Text>
            ) : (
              <VStack gap={1.5}>
                {runs.map((r) => {
                  const s = (r.summary ?? {}) as Record<string, unknown>;
                  return (
                    <Code key={r.id} color="secondary">
                      <AppIcon name={r.ok ? "CheckCircle2" : "XCircle"} size="xsm" color={r.ok ? "success" : "error"} /> {fmtDateTime(r.startedAt)} {String(s.trigger ?? "")} · pub {String(s.published ?? 0)} · retry{" "}
                      {String(s.retrying ?? 0)} · fail {String(s.failed ?? 0)} · paused {String(s.paused ?? 0)}
                      {typeof s.error === "string" && ` · ${s.error}`}
                    </Code>
                  );
                })}
              </VStack>
            )}
          </VStack>
        </Card>
      </Grid>

      <Card padding={0}>
        <VStack gap={0.5} padding={4}>
          <Heading level={2}>Outside services</Heading>
          <Text type="supporting">Configured through environment variables. Values are never shown.</Text>
        </VStack>
        <List hasDividers>
          {SERVICES.map((s) => {
            const ok = s.vars.every((v) => !!process.env[v]);
            return (
              <ListItem
                key={s.name}
                startContent={ok ? <AppIcon name="CheckCircle2" size="sm" color="success" /> : <AppIcon name="CircleDashed" size="sm" color="secondary" />}
                label={s.name}
                description={
                  <Text type="supporting">
                    {s.note} <Code color="secondary">{s.vars.join(", ")}</Code>
                  </Text>
                }
                endContent={
                  <HStack gap={2}>
                    <Pill tone="slate">{s.phase}</Pill>
                    {ok ? <Pill tone="green">Configured</Pill> : <Pill tone="amber">Not set</Pill>}
                  </HStack>
                }
              />
            );
          })}
        </List>
      </Card>
    </VStack>
  );
}
