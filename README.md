# LookAround Social

Internal tool for planning, writing, approving, scheduling and publishing social posts for every LookAround brand (LookAround, GoLookAround, EFM, Range OS) on Instagram, Facebook, LinkedIn and YouTube. Built from [LookAround_Social_PRD.pdf](LookAround_Social_PRD.pdf); the visual language (Poppins, the `#3B82F6 → #2563EB` gradient, `#13152B` ink on a `#F4F5FA` page, 18px soft-shadow cards, light sidebar) comes from the GoLookAround admin console in `9. GLA/apps/admin`.

- **Where things stand:** [progress.md](progress.md)
- **What we need from outside (Meta, LinkedIn and Google API access, AI provider):** [docs/LookAround-Social-External-Requirements.pdf](docs/LookAround-Social-External-Requirements.pdf)

## Stack

Next.js 16 (App Router, React 19, server actions) · Tailwind CSS 4 · Prisma 6 + PostgreSQL · Vercel Blob for media · Vercel Cron for the publisher · lucide icons. One app, no separate worker: the publisher runs every minute from `/api/cron/publish` and uses database claims, leases and idempotency keys so overlapping runs never double-post.

## Run it locally

Needs Node 22+ and pnpm. No Docker required.

```bash
pnpm install
cp .env.example .env
# fill TOKEN_ENCRYPTION_KEY and CRON_SECRET:
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

pnpm db:local          # terminal 1 — real Postgres on 127.0.0.1:5433, data in ./.pgdata
pnpm db:deploy         # apply migrations
pnpm db:seed           # Super Admin + 4 brands (+ demo data when SEED_DEMO=1)
pnpm dev               # terminal 2 — http://localhost:3000
```

Sign in as `admin@lookaround.in` / `change-me-now` (Super Admin). With demo data you also get the PRD personas, all with the same password:

| Email | Role |
| --- | --- |
| `aarav+demo@lookaround.in` | Admin (approves posts) |
| `meera+demo@lookaround.in` | Content Manager (creates posts) |
| `rohan+demo@lookaround.in` | Viewer |

Locally nothing calls the cron, so use **System health → Run publisher now**, retry a post from its page, or:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/publish
```

### Sandbox accounts

Until Meta, LinkedIn and Google approve our developer apps, accounts are **sandbox** accounts that publish through a simulated adapter — nothing leaves the building. Add one from **Social accounts**. To rehearse failures, put a tag in the caption:

| Tag | What happens |
| --- | --- |
| `[sim:flaky]` | Fails once with a temporary error, retries with backoff, then publishes |
| `[sim:rate]` | Rate-limited once, then publishes |
| `[sim:fail]` | Permanent failure — no retry, shows the error and a Retry button |
| `[sim:auth]` | Token revoked — account goes to *Needs reconnection*, its posts pause, admins are notified |

Sandbox accounts also have an **Expire token** button for the reconnect flow (PRD §9.4).

## Deploy to Vercel

1. Use a **Pro** team (Hobby is non-commercial only and limits crons to once a day; the publisher needs every minute).
2. Import the repo. Install **Neon** from the Marketplace (sets `DATABASE_URL` and `DATABASE_URL_UNPOOLED`) and create a **Blob** store (sets `BLOB_READ_WRITE_TOKEN`).
3. Add `TOKEN_ENCRYPTION_KEY` and `CRON_SECRET`. The `vercel-build` script runs migrations on every deploy; `vercel.json` schedules the publisher every minute.
4. Seed the first Super Admin once: `vercel env pull .env.production.local`, then run `pnpm db:seed` against it with `SEED_DEMO=0` and a strong `SEED_ADMIN_PASSWORD`.

## Commands

| Command | Does |
| --- | --- |
| `pnpm dev` | Dev server |
| `pnpm build` / `pnpm start` | Production build / serve |
| `pnpm lint` / `pnpm typecheck` | ESLint / TypeScript |
| `pnpm db:local` | Local Postgres without Docker |
| `pnpm db:migrate` | Create + apply a migration after editing `prisma/schema.prisma` |
| `pnpm db:deploy` | Apply existing migrations |
| `pnpm db:seed` | Seed (safe to re-run) |
| `pnpm db:studio` | Prisma Studio |

## Where things live

```
prisma/schema.prisma        data model (PRD §11)
src/lib/access.ts           roles, brand scoping, permission checks (every page and action goes through this)
src/lib/platforms.ts        per-platform capabilities and limits (PRD §6) — "verify" values in Phase 0
src/lib/validation.ts       live + server-side post validation
src/lib/publishing/         adapters (simulated now, live in Phase 3) and the publisher engine
src/actions/                server actions: posts, media, accounts, admin, notifications
src/app/(app)/              signed-in pages; src/app/login for sign-in
src/components/editor/      the post editor (base content + per-platform tabs, preview, media picker)
```
