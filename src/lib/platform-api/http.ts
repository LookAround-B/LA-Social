import type { ErrorClass } from "@prisma/client";

// Every platform call goes through here so failures always come back
// classified (PRD §10.2). Tokens travel in headers or bodies, never in URLs,
// so an error message or log line can't leak one.

export class PlatformError extends Error {
  constructor(
    public errorClass: ErrorClass,
    message: string,
    public retryAfterSec?: number,
    public raw?: unknown,
  ) {
    super(message);
  }
}

export type CallInit = RequestInit & { timeoutMs?: number };

/** fetch with a timeout; a network failure or timeout is TRANSIENT (and ambiguous — the request may have landed). */
export async function call(url: string, { timeoutMs = 30_000, ...init }: CallInit = {}): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    throw new PlatformError("TRANSIENT", `${new URL(url).hostname} ${timedOut ? "didn't answer in time" : "couldn't be reached"}.`);
  }
}

export async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { body: text.slice(0, 500) };
  }
}

export function retryAfter(res: Response): number | undefined {
  const n = Number(res.headers.get("retry-after"));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Same words, ignoring whitespace differences platforms introduce. */
export function sameText(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (s: string | null | undefined) => (s ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  return norm(a) === norm(b);
}
