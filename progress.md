# LookAround Social — Progress

Tracks build progress against [LookAround_Social_PRD.pdf](LookAround_Social_PRD.pdf) (v2.0). Requirement IDs match the PRD.
**Legend:** ✅ done · 🟡 partly done · ⏳ blocked on something outside engineering · ⬜ not started

_Last updated: 23 Nov 2026_

## Where we are

**Phases 1 and 2 are built, and the Phase 3 integrations are written but have not yet posted anything real.** Sign-in and publishing for Instagram, Facebook, LinkedIn and YouTube are in place, with credentials for all three developer apps (checked as valid on 23 Nov). They are tested against simulated platform responses; **no real account has been connected and no real post has been made**.

What's left before a first real post: sign in to Google and Meta with a test account, and get LinkedIn's approval (see *To connect the first account*).

| Phase | Status |
| --- | --- |
| 0 · Feasibility and approvals | 🟡 Developer apps created, credentials valid. One real test post per platform still to do |
| 1 · Foundation | ✅ Mostly done (gaps below) |
| 2 · Content operations | ✅ Mostly done, publishing simulated |
| 3 · Publishing integrations | 🟡 Built and tested against simulated responses; not yet run against real accounts |
| 4 · Analytics | ⬜ Placeholder page only (honest "not available yet", never zeros) |
| 5 · AI and advanced | ⬜ Editor has a disabled "AI assist" button |

## To connect the first account

Rechecked on 23 Nov, after the settings were changed, by asking each platform without signing in:

| Platform | Credentials | What's missing |
| --- | --- | --- |
| Google | ✅ valid | Redirect address accepted. Only a real sign-in will show whether YouTube Data API v3 is enabled in `golookaround-posting` and who the consent screen lets in |
| LinkedIn | ✅ valid | Redirect address accepted. **Blocked:** `unauthorized_scope_error` for all three company-page permissions; only `w_member_social` (personal profiles) is granted. Needs Community Management API, which LinkedIn grants only to a new app with no other API products, so expect a second app and a new client ID and secret |
| Meta | ✅ valid (app "Content Scheduling") | Permissions and redirect address can't be checked without signing in. Meta lists one person with a role on the app (an administrator). Everyone else who connects needs a role until app review. No privacy policy URL is set |
| AI | — | No key supplied yet |

The addresses are in the README under *Real accounts*.

## Corrections to the 12 Nov version

Connecting real platforms showed that three things reported as finished were only safe because publishing was simulated. All are fixed, and each has a test that fails without the fix:

- **An automatic or manual retry did not check the platform first** (PUB-02, PUB-08). If a platform accepted a post and the reply was lost, the retry would have posted it twice. The check only existed for crashed runs, and the idempotency key was stored but never used.
- **Two overlapping runs could both finish the same processing video**, which on Instagram and LinkedIn is the step that makes it public.
- **Resuming after a lapsed sign-in could upload a video again.**

Also: the requirements PDF says it is unclear whether YouTube locks uploads from unaudited projects to private. Google's current page says they are **not** restricted. The app reports it if YouTube changes a video's visibility.

## How it was verified

On 23 Nov 2026:

- **29 platform tests** (`pnpm test`): requests and responses for all four platforms, error classes, sign-in, Meta callback signatures, file rules.
- **12 publisher tests** against a separate test database and a fake platform: lost replies, dropped connections, edits before a retry, crashes, three runs at once, refreshed and revoked sign-ins. Each safeguard was switched off in turn to confirm a test catches it.
- **23 browser checks** of connecting: correct sign-in pages, no secrets in addresses, forged/replayed/cancelled returns refused, tokens never reach the browser, one brand per account, Viewers and other users kept out, and a bad token (against the real Meta API) marking the account for reconnection.

On 12 Nov 2026:

These ran against the local Postgres with sandbox accounts:

- **Browser end to end** (headless Chrome, real sign-in): Meera (Content Manager) built a GoLookAround post in the editor (two accounts, image from the library, caption, time) and submitted it for review → toast *"Submitted for review"*. She had no Approve button. Aarav (Admin) approved it from the Approvals queue → *"Approved and scheduled"*, status **Scheduled**.
- **Publisher scenarios** through `/api/cron/publish`: no secret → **401**. Flaky post → *Awaiting retry* (backoff ~1 min) → **Published on attempt 2**. `[sim:fail]` → **Failed**, no retry. 2 h overdue → **Failed (missed its slot)**, nothing posted. `[sim:auth]` → account **Needs reconnection**, that post and a later post on the same account **Paused**, admins notified.
- **No duplicates:** 12 due posts, 3 publisher runs fired at the same moment → 12 published, **exactly one** publish attempt each.
- **Crash recovery:** a job stuck in *Publishing* after the platform had accepted it → marked Published **without calling the platform again**; one stuck before reaching the platform → re-queued and published once.
- **Reconnect flow** in the browser: Reconnect → *"3 paused posts are waiting"* → Resume → re-queued.
- **Uploads:** real PNG accepted and stored; a text file renamed `.png` rejected by the server's content check.
- `pnpm typecheck`, `pnpm lint` and `next build` all pass; every screen renders with no console errors.

## Requirements

### 7.1 Authentication and user management
| ID | Status | Notes |
| --- | --- | --- |
| AUTH-01 | ✅ | Email + password (bcrypt), server-side sessions; only a SHA-256 of the cookie token is stored. Google SSO is open decision 2. |
| AUTH-02 | ✅ | 12 h idle timeout, 7 day absolute, sign-out, sessions revoked on deactivate / role change / password reset. |
| AUTH-03 | ✅ | Super Admin (global) + Admin / Content Manager / Viewer on an organisation or a single brand. |
| AUTH-04 | 🟡 | Invite, change role, remove access, deactivate, reset password, access summary. **No email yet** — the temporary password is shown once to the admin. |
| AUTH-05 | ⬜ | 2FA (P1). |
| AUTH-06 | ✅ | Every page and server action checks role on the brand server-side (`src/lib/access.ts`). Postgres RLS (§10.4) not yet added. |

### 7.2 Organisations and brands
| ID | Status | Notes |
| --- | --- | --- |
| ORG-01 | 🟡 | Create organisations. Edit / archive / logo not built. |
| ORG-02 | 🟡 | Brands with name, description, colour, guidelines (text). Logo and attached guideline files not built. |
| ORG-03 | ✅ | Every post, asset, account, campaign and audit row carries its brand. |
| ORG-04 | ✅ | Global switcher incl. "All brands"; last choice remembered. |
| ORG-05 | 🟡 | Approval on/off, self-approval, timezone, default hashtags. Default link-tracking parameters not built. |
| ORG-06 | ✅ | Archive pauses scheduled publishes, keeps history. |
| ORG-07 | 🟡 | Guidelines shown in the editor. AI context comes with Phase 5. |

### 7.3 Social accounts
| ID | Status | Notes |
| --- | --- | --- |
| ACC-01 | 🟡 | Sign-in for Meta, LinkedIn and Google, then a picker for which accounts belong to the brand. Not yet run with a real account. |
| ACC-02 | ✅ | Card: platform, name, handle, brand, status, last sync, permissions. |
| ACC-03 | ✅ | Disconnect (deletes tokens, pauses posts), reconnect through the platform, test against the platform's API. |
| ACC-04 | ✅ | AES-256-GCM in a separate table. Refreshed on demand and daily; admins warned 10, 3 and 1 days before a LinkedIn sign-in runs out (it can't be renewed automatically). |
| ACC-05 | ✅ | Revoked token → *Needs reconnection*, posts paused, admins notified; resume after reconnect. |
| ACC-06 | ✅ | Granted and declined permissions shown. |
| ACC-07 | 🟡 | Publish log per post/platform; no per-account log view yet. |

### 7.4 Media library
| ID | Status | Notes |
| --- | --- | --- |
| MED-01 | ✅ | Browser → Vercel Blob direct (client tokens, multipart over 50 MB, up to 2 GB). Without a Blob token, local `./.uploads` served only to signed-in users. |
| MED-02 | 🟡 | Folders, rename, move, delete, search by name/tag, filter by type and brand. Filter by uploader not built. |
| MED-03 | 🟡 | Name, type, size, dimensions, duration, uploader, brand, tags. Codec not extracted. |
| MED-04 | 🟡 | Type checked from file bytes, size limits. **Malware scanning not wired** — decision needed (see PDF). |
| MED-05 | 🟡 | Image/video previews render in the browser; no generated thumbnails. |
| MED-06 | ✅ | "Used in" list; delete refused while attached to an unfinished post. |
| MED-07 | ✅ | Library picker with search and upload inside the editor. |
| MED-08 | ✅ | Aspect ratio, duration, item count, image-vs-video checks per platform format. |

### 7.5 Content manager
| ID | Status | Notes |
| --- | --- | --- |
| CON-01 | ✅ | Brand, accounts, content type, caption, hashtags, media, schedule, campaign, notes. |
| CON-02 | ✅ | Video / single image / carousel / text / link; per-platform format (Reel, Short, Video, Feed …). Unsupported accounts are disabled with a reason. |
| CON-03 | ✅ | Live validation per platform; the server re-checks before submit/schedule. |
| CON-04 | ✅ | Base caption + per-platform overrides, "Customised" badge, "Use base caption" reset. |
| CON-05 | ✅ | Save draft, edit, duplicate, delete draft, schedule, per-platform preview. |
| CON-06 | 🟡 | Version check blocks overwriting someone else's save. No autosave yet. |
| CON-07 | 🟡 | Title, description, tags, visibility, made-for-kids (required), custom thumbnail. **Category** not built — videos go out as People & Blogs. |
| CON-08 | 🟡 | Brand default hashtags only. Caption templates and hashtag groups not built. |
| CON-09 | ⬜ | UTM parameters (P2). |
| CON-10 | 🟡 | Internal notes. Comment threads not built (P2). |

### 7.6 Calendar and scheduling
| ID | Status | Notes |
| --- | --- | --- |
| CAL-01 | 🟡 | Month and week views + list (Posts). Filter by brand and platform. Day view and status filter on the calendar not built. |
| CAL-02 | ✅ | One post, several platforms, optional per-platform times. |
| CAL-03 | ✅ | Drag and drop to another day (keeps time of day); cancel, duplicate. |
| CAL-04 | ✅ | Stored in UTC, shown in the brand timezone (IST default), labelled. |
| CAL-05 | ✅ | Posts page tabs: upcoming, in review, drafts, publishing, published, failed. |
| CAL-06 | ✅ | 5-minute lock window (constant, not yet a setting). |
| CAL-07 | 🟡 | Past times blocked. Clash and frequency warnings not built. |
| CAL-08, CAL-09 | ⬜ | Content gaps, best-time suggestions (P2). |

### 7.7 Approval workflow
| ID | Status | Notes |
| --- | --- | --- |
| APR-01 – APR-03 | ✅ | Per-brand toggle; full state model; reject needs a comment; creator notified. |
| APR-04 | ✅ | Editing approved content (or dragging it on the calendar) sends it back for review. Minor-edit exception not built. Setting the *first* publish time on an approved post is allowed. |
| APR-05 | ✅ | Creators can't approve their own posts unless the brand allows it; Super Admins can. |
| APR-06 | ⬜ | Multi-step approvals (P2). |

### 7.8 Publishing engine
| ID | Status | Notes |
| --- | --- | --- |
| PUB-01 | ✅ | Vercel Cron every minute → `/api/cron/publish`; no browser needed. |
| PUB-02 | ✅ | Compare-and-set claims for publishing and for finishing uploads; after any unclear outcome the platform is checked first. (The platforms offer no idempotency keys of their own.) |
| PUB-03 | ✅ | Scheduled, Queued, Publishing, Submitted, Published, Awaiting retry, Failed, Cancelled (+ Paused). |
| PUB-04 | ✅ | Backoff with ±20% jitter per error class (PRD §10.2 policy); no retry for validation/auth. |
| PUB-05 | ✅ | Submitted uploads polled every 30 s, timeout after 2 h. |
| PUB-06 | ✅ | Append-only publish log: attempt, outcome, error class, request summary, raw response. |
| PUB-07 | ✅ | Failures stay visible with a plain explanation and one-click retry. |
| PUB-08 | ✅ | Expired leases reclaimed, at most 5 times. If the check itself fails, nothing is posted. |
| PUB-09 | ✅ | More than 60 min late → flagged, not posted, retry to confirm. |
| PUB-10 | ⬜ | Rate limiter and quota tracker. |
| PUB-11 | 🟡 | Sandbox accounts act as dry-run targets. |
| Live adapters | 🟡 | `src/lib/publishing/live/`. Written to the Nov 2026 docs (Graph v27.0, LinkedIn 202611, YouTube v3). **First real post per platform still to do.** |

### 7.9 AI assistant — ⬜ all (AI-01 … AI-09). PRD open decision 3 recommends pulling AI-01/02 into Phase 2.

### 7.10 Analytics — ⬜ all (Phase 4). Placeholder page shows only our own publish counts and labels the rest "Not available yet" (ANA-07).

### 7.11 Dashboard
| ID | Status | Notes |
| --- | --- | --- |
| DSH-01 | 🟡 | Scheduled, published (30 days), drafts, connected accounts, filtered by brand. No views/engagement (Phase 4) and no date-range filter. |
| DSH-02, DSH-03, DSH-05 | ✅ | Coming up this week, recent activity, needs-attention panel. |
| DSH-04 | ⬜ | Phase 4. |

### 7.12 Notifications
| ID | Status | Notes |
| --- | --- | --- |
| NTF-01 | ✅ | Notification centre, unread badge, links to the item. |
| NTF-02 | 🟡 | Published, failed, approval requested/approved/rejected, needs reconnection. "Upcoming scheduled post" not built. |
| NTF-03 | ⬜ | Per-user preferences. |
| NTF-04 | ⏳ | Email needs a provider (Resend recommended in the PDF). |

### 7.13 Audit and administration
| ID | Status | Notes |
| --- | --- | --- |
| ADM-01 | ✅ | Insert-only audit of sign-ins, role changes, connections, posts, approvals, schedules, publishes, deletes, exports. |
| ADM-02 | ✅ | Filter by action, person, date (brand via switcher); CSV export for Super Admins. |
| ADM-03 | ✅ | System health: last run, success rate, queue by state, run history, outside-services checklist, "Run publisher now". |
| ADM-04 | ⬜ | Retention settings (P2). |

## Decisions I made (please check)

- **One Next.js app, no separate worker.** You chose Vercel-only hosting, and Vercel can't run an always-on worker. The publisher runs from Vercel Cron every minute, and Postgres row claims, leases and idempotency keys replace Redis/BullMQ. This was tested for duplicates and crash recovery. It needs **Vercel Pro**, since Hobby cron runs only once a day and is non-commercial.
- **Database: Neon** from the Vercel Marketplace. "Vercel Postgres" no longer exists, and Neon is its replacement. Its free plan is fine to start.
- **Prisma 6**, matching GLA. Prisma 7 changes the client setup; upgrade later as its own task.
- **Next.js Cache Components turned off.** Every screen is live, per-user data. Revisit before Next 17, which turns it on by default.
- **Email + password sign-in** for now. Google SSO is a small add-on once the Google Cloud project exists (open decision 2).
- **Media URLs are public but unguessable** in Blob. The PRD prefers private URLs with signed links; that is listed under Next steps.
- **"All brands" is the default view** for people with several brands.
- **Super Admins can approve their own posts.** Other creators can't, unless the brand allows self-approval.
- **The editor time is the brand's timezone.** All brands default to IST.

## Next steps (in order)

1. **You:** deploy on free Vercel Hobby (personal use for now; Hostinger later) with Neon, Blob and a cron-job.org timer for the every-minute publisher (README, *Deploy to Vercel*). Then Aashish adds the live return addresses and connects LookAround's accounts from the live site.
2. First deploy to Vercel, seed the real Super Admin and invite the team. The Alpha calendar and drafts are usable immediately.
3. Phase 0 spike: one real post per platform from test accounts, fixing whatever differs from the docs.
4. Email notifications (NTF-04) and invites by email (AUTH-04).
5. AI captions (AI-01, AI-02, AI-07) if open decision 3 is "yes".
6. Gaps above that matter for MVP acceptance: malware scanning (MED-04), Postgres RLS (§10.4), private media URLs, rate/quota tracking (PUB-10).
7. Run the tests in CI, and turn the browser checks into Playwright tests.

## Housekeeping

- Code lives in the private repo https://github.com/LookAround-B/LA-Social (`main`). `.env`, `.pgdata` and `.uploads` are git-ignored; PDFs and images are marked binary in `.gitattributes`.
- The local Postgres also holds an unused `lookaround_social` database from the first attempt, created with the wrong (WIN1252) encoding. The app uses `lookaround`. The old one is safe to drop.
