// `pnpm check`: everything that must pass before a deploy, then a smoke test of
// the real production build.
//
//   1. typecheck, lint, unit tests, Astryx doctor
//   2. database: can we reach it, are migrations applied (vercel-build applies pending ones)
//   3. production build (same `pnpm build` Vercel runs)
//   4. start the build and request every page:
//        - signed out: /login renders, protected pages redirect to /login, static assets load
//        - signed in: every app page renders with no server error. Uses a temporary
//          session for an active Super Admin (or SMOKE_USER_EMAIL), deleted afterwards.
//
// Flags: --skip-build reuses the existing .next build. SMOKE_SKIP_AUTH=1 skips step 4's signed-in part.

import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { PrismaClient } from "@prisma/client";

const skipBuild = process.argv.includes("--skip-build");
const results = [];
const t0 = Date.now();

const c = (code) => (s) => (process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = c(32), red = c(31), dim = c(2), bold = c(1), yellow = c(33);

function run(cmd, args, { quiet = false } = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: quiet ? "pipe" : "inherit", env: process.env });
    let out = "";
    if (quiet) {
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (out += d));
    }
    p.on("close", (code) => resolve({ ok: code === 0, out }));
  });
}

async function step(name, fn) {
  const start = Date.now();
  process.stdout.write(`\n${bold("▶ " + name)}\n`);
  let ok = false;
  let note = "";
  try {
    const r = await fn();
    ok = r === undefined || r === true || r?.ok === true;
    note = r?.note ?? "";
  } catch (e) {
    note = e instanceof Error ? e.message : String(e);
  }
  const secs = ((Date.now() - start) / 1000).toFixed(1);
  results.push({ name, ok, note, secs });
  console.log(ok ? green(`✔ ${name}`) : red(`✘ ${name}`), dim(`${secs}s`), note ? (ok ? dim(note) : red(note)) : "");
  return ok;
}

function freePort() {
  return new Promise((resolve) => {
    const srv = createServer().listen(0, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// ── 1. static checks ─────────────────────────────────────────────────────────
await step("Typecheck", () => run("pnpm", ["typecheck"]));
await step("Lint", async () => {
  const r = await run("pnpm", ["lint", "--max-warnings=0"]);
  return { ok: r.ok, note: r.ok ? "" : "errors or warnings above" };
});
await step("Unit tests", () => run("pnpm", ["test"]));
await step("Astryx doctor", async () => {
  const r = await run("pnpm", ["exec", "astryx", "doctor", "--built", "."], { quiet: true });
  const summary = r.out.match(/pass: \d+, warn: \d+, fail: \d+/)?.[0] ?? "no summary";
  const warns = [...r.out.matchAll(/^\[(warn|fail)\].*$/gm)].map((m) => m[0].slice(0, 160));
  if (warns.length) console.log(warns.join("\n"));
  return { ok: r.ok && !/warn: [1-9]|fail: [1-9]/.test(summary), note: summary };
});

// ── 2. database ──────────────────────────────────────────────────────────────
const db = new PrismaClient();
await step("Database reachable", async () => {
  await db.$queryRaw`SELECT 1`;
  return { ok: true, note: `${await db.user.count()} users` };
});
await step("Migrations", async () => {
  const r = await run("pnpm", ["exec", "prisma", "migrate", "status"], { quiet: true });
  if (/up to date/i.test(r.out)) return { ok: true, note: "schema up to date" };
  if (/not yet been applied/i.test(r.out)) return { ok: true, note: "pending migrations — vercel-build will apply them" };
  console.log(r.out.split("\n").slice(-8).join("\n"));
  return { ok: false, note: "prisma migrate status failed" };
});

// ── 3. production build ──────────────────────────────────────────────────────
const built = skipBuild
  ? await step("Production build", () => ({ ok: true, note: "skipped (--skip-build)" }))
  : await step("Production build", () => run("pnpm", ["build"]));

// ── 4. smoke test the built app ──────────────────────────────────────────────
if (built) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = spawn("pnpm", ["exec", "next", "start", "-p", String(port)], { env: { ...process.env, NODE_ENV: "production" }, detached: true });
  let serverLog = "";
  server.stdout.on("data", (d) => (serverLog += d));
  server.stderr.on("data", (d) => (serverLog += d));
  const stop = () => {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {}
  };
  process.on("exit", stop);

  const ready = await step("Start production server", async () => {
    for (let i = 0; i < 60; i++) {
      try {
        await fetch(`${base}/login`, { redirect: "manual" });
        return { ok: true, note: base };
      } catch {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    console.log(serverLog.slice(-2000));
    return { ok: false, note: "did not start within 30s" };
  });

  /** GET a path; fail on 5xx, Next's error page, or an unexpected status. */
  async function hit(path, { cookie, expect = 200, contains } = {}) {
    const res = await fetch(base + path, { redirect: "manual", headers: cookie ? { cookie } : {} });
    const body = res.status === 200 ? await res.text() : "";
    const problems = [];
    if (res.status !== expect) problems.push(`HTTP ${res.status}, expected ${expect}${res.headers.get("location") ? ` → ${res.headers.get("location")}` : ""}`);
    if (/__next_error__|Application error|Internal Server Error/.test(body)) problems.push("rendered an error page");
    if (contains && !body.includes(contains)) problems.push(`missing "${contains}"`);
    return problems;
  }

  async function sweep(name, checks) {
    return step(name, async () => {
      const logBefore = serverLog.length;
      const failed = [];
      for (const [path, opts] of checks) {
        const problems = await hit(path, opts);
        console.log(`  ${problems.length ? red("✘") : green("✔")} ${path} ${problems.length ? red(problems.join("; ")) : ""}`);
        if (problems.length) failed.push(path);
      }
      const newLog = serverLog.slice(logBefore);
      const serverErrors = newLog.split("\n").filter((l) => /⨯|Error:|Unhandled/.test(l));
      if (serverErrors.length) console.log(red(serverErrors.slice(0, 15).join("\n")));
      const ok = failed.length === 0 && serverErrors.length === 0;
      return { ok, note: ok ? `${checks.length} requests` : `${failed.length} failed, ${serverErrors.length} server error lines` };
    });
  }

  if (ready) {
    await sweep("Signed-out pages and assets", [
      ["/login", { contains: "Welcome back" }],
      ["/", { expect: 307 }],
      ["/posts", { expect: 307 }],
      ["/settings/system", { expect: 307 }],
      ["/favicon.ico", {}],
      ["/icon.svg", {}],
      ["/apple-icon.png", {}],
      ["/logo.svg", {}],
      ["/login-art.svg", {}],
      ["/platforms/instagram.svg", {}],
      ["/platforms/facebook.svg", {}],
      ["/platforms/linkedin.svg", {}],
      ["/platforms/youtube.svg", {}],
    ]);

    if (process.env.SMOKE_SKIP_AUTH === "1") {
      results.push({ name: "Signed-in pages", ok: true, note: "skipped (SMOKE_SKIP_AUTH=1)", secs: "0.0" });
    } else {
      const user = process.env.SMOKE_USER_EMAIL
        ? await db.user.findUnique({ where: { email: process.env.SMOKE_USER_EMAIL } })
        : await db.user.findFirst({ where: { isSuperAdmin: true, status: "ACTIVE" } });
      if (!user) {
        results.push({ name: "Signed-in pages", ok: false, note: "no active Super Admin (set SMOKE_USER_EMAIL)", secs: "0.0" });
      } else {
        // Same shape as startSession() in src/lib/auth.ts: cookie holds the token, DB holds its SHA-256.
        const token = randomBytes(32).toString("base64url");
        const session = await db.session.create({
          data: { userId: user.id, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 15 * 60 * 1000), userAgent: "pnpm check (smoke test)" },
        });
        try {
          const cookie = `las_session=${token}`;
          const posts = await db.post.findMany({ select: { id: true }, orderBy: { updatedAt: "desc" }, take: 3 });
          const pages = [
            "/",
            "/calendar",
            "/calendar?view=week",
            "/posts",
            "/posts?tab=drafts",
            "/posts?tab=failed",
            "/posts/new",
            ...posts.map((p) => `/posts/${p.id}`),
            "/approvals",
            "/media",
            "/analytics",
            "/notifications",
            "/accounts",
            "/settings/brands",
            "/settings/users",
            "/settings/audit",
            "/settings/system",
          ];
          await sweep(`Signed-in pages (as ${user.email})`, [["/login", { cookie, expect: 307 }], ...pages.map((p) => [p, { cookie }])]);
        } finally {
          await db.session.delete({ where: { id: session.id } }).catch(() => {});
        }
      }
    }
  }
  stop();
}
await db.$disconnect();

// ── summary ──────────────────────────────────────────────────────────────────
const failed = results.filter((r) => !r.ok);
console.log(`\n${bold("Summary")} ${dim(`(${((Date.now() - t0) / 1000).toFixed(0)}s)`)}`);
for (const r of results) console.log(`  ${r.ok ? green("✔") : red("✘")} ${r.name.padEnd(42)} ${dim(r.note)}`);
console.log(failed.length ? red(`\n✘ ${failed.length} check(s) failed — not safe to deploy.`) : green("\n✔ All checks passed."));
console.log(yellow("  Not covered: browser-only errors (hydration, click handlers). Click through changed screens once."));
process.exit(failed.length ? 1 : 0);
