"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Hash,
  ImagePlus,
  Lock,
  LoaderCircle,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { ContentType } from "@prisma/client";
import { savePost, type PostInputT } from "@/actions/posts";
import type { LibraryAsset } from "@/actions/media";
import { CONTENT_TYPES, PLATFORMS, defaultFormat, formatsFor, supports } from "@/lib/platforms";
import { countHashtags, validateVariant, type Issue } from "@/lib/validation";
import { VARIANT_STATUS } from "@/lib/status";
import { BrandDot, PlatformIcon, Pill, cn } from "@/components/ui";
import { LibraryModal } from "./library-modal";
import { Preview } from "./preview";
import type { EditorBrand, EditorPost, EditorVariant } from "./types";
import { toast } from "@/lib/toast";

const FROZEN = ["PUBLISHED", "CANCELLED"];

export function PostEditor({
  brands,
  initial,
  blob,
  readOnly,
  readOnlyReason,
  nowIso,
}: {
  brands: EditorBrand[];
  initial: EditorPost;
  blob: boolean;
  readOnly: boolean;
  readOnlyReason?: string;
  /** Server time, so the earliest-allowed time renders the same on server and client. */
  nowIso: string;
}) {
  const router = useRouter();
  const [post, setPost] = useState<EditorPost>(initial);
  const [tab, setTab] = useState<string | null>(initial.variants[0]?.accountId ?? null);
  const [library, setLibrary] = useState<null | "media" | "thumbnail">(null);
  const [saving, start] = useTransition();

  const brand = brands.find((b) => b.id === post.brandId) ?? brands[0];
  const accountById = useMemo(() => new Map(brand.accounts.map((a) => [a.id, a])), [brand]);
  const isNew = !post.id;
  const set = (patch: Partial<EditorPost>) => setPost((p) => ({ ...p, ...patch }));
  const setVariant = (accountId: string, patch: Partial<EditorVariant>) =>
    setPost((p) => ({ ...p, variants: p.variants.map((v) => (v.accountId === accountId ? { ...v, ...patch } : v)) }));

  const changeBrand = (brandId: string) => {
    setPost((p) => ({ ...p, brandId, variants: [], media: [], thumbnail: null, campaign: "" }));
    setTab(null);
  };

  const changeType = (type: ContentType) => {
    setPost((p) => {
      const variants = p.variants
        .filter((v) => {
          const a = accountById.get(v.accountId);
          return a && supports(a.platform, type);
        })
        .map((v) => ({ ...v, format: defaultFormat(accountById.get(v.accountId)!.platform, type) }));
      const keepMedia = type === "TEXT" || type === "LINK" ? [] : p.media.filter((m) => (type === "VIDEO" ? m.kind === "VIDEO" : m.kind === "IMAGE"));
      return { ...p, contentType: type, variants, media: keepMedia };
    });
  };

  const toggleAccount = (accountId: string) => {
    const a = accountById.get(accountId)!;
    const on = post.variants.some((v) => v.accountId === accountId);
    if (on) {
      const v = post.variants.find((x) => x.accountId === accountId)!;
      if (v.status && FROZEN.includes(v.status)) return;
      const rest = post.variants.filter((x) => x.accountId !== accountId);
      set({ variants: rest });
      if (tab === accountId) setTab(rest[0]?.accountId ?? null);
    } else {
      set({
        variants: [
          ...post.variants,
          { accountId, format: defaultFormat(a.platform, post.contentType), caption: null, title: null, description: null, tags: [], visibility: a.platform === "YOUTUBE" ? "public" : null, madeForKids: null, publishAt: null, status: null },
        ],
      });
      setTab(accountId);
    }
  };

  // Live validation per variant (CON-03). Published/cancelled variants are history, not checked.
  const issues = useMemo(() => {
    const out: Record<string, Issue[]> = {};
    for (const v of post.variants) {
      const a = accountById.get(v.accountId);
      if (!a || (v.status && FROZEN.includes(v.status))) {
        out[v.accountId] = [];
        continue;
      }
      out[v.accountId] = validateVariant(
        { platform: a.platform, format: v.format, caption: v.caption ?? post.baseCaption, title: v.title, description: v.description, tags: v.tags, madeForKids: v.madeForKids, simulated: a.isSimulated },
        { contentType: post.contentType, media: post.media, linkUrl: post.linkUrl },
      );
      if (a.status === "NEEDS_RECONNECTION") out[v.accountId].unshift({ level: "warning", field: "account", message: "This account needs reconnecting — it will be paused at publish time until an admin reconnects it." });
    }
    return out;
  }, [post, accountById]);
  const errorCount = Object.values(issues).flat().filter((i) => i.level === "error").length;
  const minTime = localNow(brand.timezone, nowIso);

  function save(intent: PostInputT["intent"]) {
    start(async () => {
      const res = await savePost({
        id: post.id,
        version: post.version,
        brandId: post.brandId,
        title: post.title,
        contentType: post.contentType,
        baseCaption: post.baseCaption,
        linkUrl: post.linkUrl || null,
        campaign: post.campaign.trim() || null,
        notes: post.notes || null,
        mediaIds: post.media.map((m) => m.id),
        thumbnailId: post.contentType === "VIDEO" ? (post.thumbnail?.id ?? null) : null,
        scheduledAt: post.scheduledAt || null,
        // eslint-disable-next-line @typescript-eslint/no-unused-vars -- status is display-only
        variants: post.variants.map(({ status, ...v }) => v),
        intent,
      });
      if (!res.ok) {
        toast(res.error, false);
        return;
      }
      toast(res.message ?? "Saved.");
      if (isNew) router.push(`/posts/${res.data!.id}`);
      else router.refresh();
    });
  }

  const status = post.status;
  const variant = post.variants.find((v) => v.accountId === tab) ?? null;
  const variantAccount = variant ? accountById.get(variant.accountId) : null;
  const disabled = readOnly || saving;
  const hashtagCount = countHashtags(post.baseCaption);
  const mediaKind = post.contentType === "VIDEO" ? "VIDEO" : "IMAGE";
  const needsMedia = post.contentType !== "TEXT" && post.contentType !== "LINK";

  // Which buttons make sense for this post right now.
  const primary: { label: string; intent: PostInputT["intent"] } | null = readOnly
    ? null
    : status === "SCHEDULED"
      ? brand.approvalRequired
        ? null
        : { label: "Save & keep scheduled", intent: "schedule" }
      : status === "APPROVED"
        ? { label: "Schedule", intent: "schedule" }
        : status === "READY_FOR_REVIEW"
          ? null
          : brand.approvalRequired
            ? { label: "Submit for review", intent: "submit" }
            : { label: "Schedule", intent: "schedule" };
  const secondaryLabel = isNew || status === "DRAFT" || status === "REJECTED" ? "Save draft" : "Save changes";

  return (
    <div className="pb-24">
      {readOnly && readOnlyReason && (
        <div className="mb-4 flex items-center gap-2.5 rounded-[14px] border border-line bg-surface-alt px-4 py-3 text-[13px] text-ink-2">
          <Lock size={15} /> {readOnlyReason}
        </div>
      )}

      <div className="grid grid-cols-1 gap-[18px] xl:grid-cols-[1.12fr_1fr]">
        {/* ── Compose ─────────────────────────────────────────── */}
        <section className="card card-pad space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_200px]">
            <div>
              <label className="label" htmlFor="title">Working title</label>
              <input id="title" className="input" value={post.title} disabled={disabled} maxLength={140} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Monsoon escapes — hero carousel" />
              <p className="hint">Internal only — never published.</p>
            </div>
            <div>
              <label className="label" htmlFor="brand">Brand</label>
              {isNew && brands.length > 1 ? (
                <select id="brand" className="select" value={post.brandId} onChange={(e) => changeBrand(e.target.value)}>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              ) : (
                <div className="input flex items-center gap-2" aria-readonly>
                  <BrandDot color={brand.color} /> {brand.name}
                </div>
              )}
              <p className="hint">{brand.approvalRequired ? "Needs approval before it can be scheduled." : "No approval step for this brand."}</p>
            </div>
          </div>

          <div>
            <span className="label">What are you posting?</span>
            <div className="segmented">
              {CONTENT_TYPES.map((t) => (
                <button key={t.id} type="button" className="tab" data-active={post.contentType === t.id} disabled={disabled} onClick={() => changeType(t.id)} title={t.hint}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="label">Publish to</span>
            {brand.accounts.length === 0 ? (
              <p className="rounded-[12px] border border-dashed border-line px-4 py-3 text-[13px] text-ink-2">
                {brand.name} has no connected accounts yet. An admin can add them under <strong>Social accounts</strong>.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {brand.accounts.map((a) => {
                  const on = post.variants.some((v) => v.accountId === a.id);
                  const ok = supports(a.platform, post.contentType);
                  const frozen = post.variants.find((v) => v.accountId === a.id)?.status;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      disabled={disabled || (!ok && !on) || a.status === "DISCONNECTED" || (!!frozen && FROZEN.includes(frozen))}
                      onClick={() => toggleAccount(a.id)}
                      title={!ok ? `${PLATFORMS[a.platform].label} can't publish ${post.contentType.toLowerCase()} posts` : a.displayName}
                      className={cn(
                        "flex items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3 text-[12.5px] font-medium transition disabled:opacity-45",
                        on ? "border-primary bg-primary-soft text-ink" : "border-line bg-surface text-ink-2 hover:border-primary-line",
                      )}
                    >
                      <PlatformIcon platform={a.platform} size={22} />
                      <span className="max-w-[150px] truncate">{a.displayName}</span>
                      {a.isSimulated && <span className="rounded bg-line-soft px-1 text-[9.5px] font-bold uppercase tracking-wide text-muted">Sandbox</span>}
                      {a.status === "NEEDS_RECONNECTION" && <AlertTriangle size={13} className="text-warning" />}
                      {on && <CheckCircle2 size={14} className="text-primary" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {needsMedia && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="label mb-0">{post.contentType === "VIDEO" ? "Video" : post.contentType === "CAROUSEL" ? "Images (in order)" : "Image"}</span>
                {post.media.length > 0 && !disabled && (
                  <button type="button" className="text-[12px] font-semibold text-primary" onClick={() => setLibrary("media")}>
                    Change
                  </button>
                )}
              </div>
              {post.media.length === 0 ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setLibrary("media")}
                  className="flex w-full flex-col items-center justify-center gap-1.5 rounded-[14px] border-2 border-dashed border-line px-4 py-8 text-[13px] text-ink-2 transition hover:border-primary-line hover:bg-primary-soft/40"
                >
                  <ImagePlus size={22} className="text-primary" />
                  <span className="font-semibold text-ink">Add from library or upload</span>
                  <span className="text-[12px] text-muted">{post.contentType === "VIDEO" ? "MP4, MOV or WebM" : "JPG, PNG, WebP or GIF"}</span>
                </button>
              ) : (
                <div className="flex flex-wrap gap-2.5">
                  {post.media.map((m, i) => (
                    <div key={m.id} className="group relative h-[92px] w-[92px] overflow-hidden rounded-[12px] border border-line bg-surface-alt">
                      {m.kind === "IMAGE" ? (
                        // eslint-disable-next-line @next/next/no-img-element -- user media preview
                        <img src={m.url} alt={m.name} className="h-full w-full object-cover" />
                      ) : (
                        <video src={m.url} muted preload="metadata" className="h-full w-full object-cover" />
                      )}
                      {!disabled && (
                        <div className="absolute inset-x-0 bottom-0 flex justify-between bg-gradient-to-t from-black/60 to-transparent p-1 opacity-0 transition group-hover:opacity-100">
                          <button type="button" aria-label="Move left" className="rounded bg-white/90 p-0.5 text-[#13152B] disabled:opacity-0" disabled={i === 0} onClick={() => set({ media: move(post.media, i, -1) })}>
                            <ArrowLeft size={13} />
                          </button>
                          <button type="button" aria-label="Remove" className="rounded bg-white/90 p-0.5 text-red-600" onClick={() => set({ media: post.media.filter((x) => x.id !== m.id) })}>
                            <Trash2 size={13} />
                          </button>
                          <button type="button" aria-label="Move right" className="rounded bg-white/90 p-0.5 text-[#13152B] disabled:opacity-0" disabled={i === post.media.length - 1} onClick={() => set({ media: move(post.media, i, 1) })}>
                            <ArrowRight size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                  {post.contentType === "CAROUSEL" && !disabled && (
                    <button type="button" onClick={() => setLibrary("media")} className="flex h-[92px] w-[92px] items-center justify-center rounded-[12px] border-2 border-dashed border-line text-primary hover:border-primary-line">
                      <ImagePlus size={20} />
                    </button>
                  )}
                </div>
              )}
              {post.contentType === "VIDEO" && post.variants.some((v) => accountById.get(v.accountId)?.platform === "YOUTUBE") && (
                <div className="mt-3 flex items-center gap-3">
                  <span className="text-[12.5px] text-ink-2">YouTube thumbnail:</span>
                  {post.thumbnail ? (
                    <span className="flex items-center gap-2 text-[12.5px] font-medium">
                      {/* eslint-disable-next-line @next/next/no-img-element -- user media preview */}
                      <img src={post.thumbnail.url} alt="" className="h-9 w-16 rounded-md object-cover" />
                      {!disabled && (
                        <button type="button" className="text-muted hover:text-danger" onClick={() => set({ thumbnail: null })} aria-label="Remove thumbnail">
                          <X size={14} />
                        </button>
                      )}
                    </span>
                  ) : (
                    <button type="button" disabled={disabled} className="btn btn-outline btn-sm" onClick={() => setLibrary("thumbnail")}>
                      Choose image
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {post.contentType === "LINK" && (
            <div>
              <label className="label" htmlFor="link">Link</label>
              <input id="link" type="url" className="input" value={post.linkUrl} disabled={disabled} onChange={(e) => set({ linkUrl: e.target.value })} placeholder="https://golookaround.com/…" />
            </div>
          )}

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label className="label mb-0" htmlFor="caption">Caption</label>
              <div className="flex items-center gap-1.5">
                {brand.defaultHashtags.length > 0 && !disabled && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ baseCaption: `${post.baseCaption.trimEnd()}\n\n${brand.defaultHashtags.join(" ")}`.trimStart() })}>
                    <Hash size={13} /> Brand hashtags
                  </button>
                )}
                <button type="button" className="btn btn-ghost btn-sm" disabled title="AI caption help arrives in a later phase (AI-01, AI-02)">
                  <Sparkles size={13} /> AI assist <span className="text-[10px] uppercase text-muted">soon</span>
                </button>
              </div>
            </div>
            <textarea
              id="caption"
              className="textarea min-h-[150px]"
              value={post.baseCaption}
              disabled={disabled}
              onChange={(e) => set({ baseCaption: e.target.value })}
              placeholder="Write once here. Each platform uses this unless you customise it on the right."
            />
            <div className="mt-1.5 flex justify-between text-[11.5px] text-muted">
              <span>{hashtagCount} hashtag{hashtagCount === 1 ? "" : "s"}</span>
              <span>{post.baseCaption.length.toLocaleString("en-IN")} characters</span>
            </div>
          </div>

          {brand.guidelines && (
            <details className="rounded-[12px] border border-line bg-surface-alt px-4 py-2.5 text-[13px]">
              <summary className="flex cursor-pointer items-center gap-2 font-semibold">
                <BookOpen size={14} className="text-primary" /> {brand.name} guidelines
              </summary>
              <p className="mt-2 whitespace-pre-wrap leading-relaxed text-ink-2">{brand.guidelines}</p>
            </details>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="when">
                Publish time <span className="font-normal text-muted">({brand.tzLabel})</span>
              </label>
              <input id="when" type="datetime-local" className="input" value={post.scheduledAt ?? ""} min={minTime} disabled={disabled} onChange={(e) => set({ scheduledAt: e.target.value || null })} />
              <p className="hint">Each platform can have its own time on the right.</p>
            </div>
            <div>
              <label className="label" htmlFor="campaign">Campaign</label>
              <input id="campaign" className="input" list="campaigns" value={post.campaign} disabled={disabled} maxLength={80} onChange={(e) => set({ campaign: e.target.value })} placeholder="Optional — groups results later" />
              <datalist id="campaigns">
                {brand.campaigns.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label className="label" htmlFor="notes">Notes for the team</label>
            <textarea id="notes" className="textarea min-h-[64px]" value={post.notes} disabled={disabled} onChange={(e) => set({ notes: e.target.value })} placeholder="Context for reviewers. Never published." />
          </div>
        </section>

        {/* ── Per platform ───────────────────────────────────── */}
        <section className="card overflow-hidden">
          {post.variants.length === 0 ? (
            <div className="flex h-full min-h-[300px] flex-col items-center justify-center px-8 py-14 text-center">
              <div className="mb-3 flex gap-1.5">
                {(["INSTAGRAM", "FACEBOOK", "LINKEDIN", "YOUTUBE"] as const).map((p) => (
                  <PlatformIcon key={p} platform={p} size={28} />
                ))}
              </div>
              <h3 className="text-[15px] font-semibold">Pick where this goes</h3>
              <p className="mt-1 max-w-xs text-[13px] text-ink-2">Choose accounts under “Publish to”. Each one gets a tab here to tailor its caption, check limits and preview it.</p>
            </div>
          ) : (
            <>
              <div className="flex gap-1 overflow-x-auto border-b border-line px-3 pt-3 no-scrollbar">
                {post.variants.map((v) => {
                  const a = accountById.get(v.accountId);
                  if (!a) return null;
                  const errs = issues[v.accountId]?.filter((i) => i.level === "error").length ?? 0;
                  const active = v.accountId === tab;
                  return (
                    <button
                      key={v.accountId}
                      type="button"
                      onClick={() => setTab(v.accountId)}
                      className={cn("-mb-px flex shrink-0 items-center gap-2 rounded-t-[12px] border border-b-0 px-3 py-2 text-[12.5px] font-semibold", active ? "border-line bg-surface text-ink" : "border-transparent text-ink-2 hover:text-ink")}
                    >
                      <PlatformIcon platform={a.platform} size={18} />
                      <span className="max-w-[110px] truncate">{a.displayName}</span>
                      {errs > 0 ? <span className="rounded-full bg-red-100 px-1.5 text-[10.5px] font-bold text-red-700 dark:bg-red-950">{errs}</span> : v.status && FROZEN.includes(v.status) ? null : <CheckCircle2 size={13} className="text-success" />}
                    </button>
                  );
                })}
              </div>
              {variant && variantAccount && (
                <VariantPanel
                  key={variant.accountId}
                  variant={variant}
                  account={variantAccount}
                  post={post}
                  issues={issues[variant.accountId] ?? []}
                  disabled={disabled || (!!variant.status && FROZEN.includes(variant.status))}
                  tzLabel={brand.tzLabel}
                  minTime={minTime}
                  onChange={(patch) => setVariant(variant.accountId, patch)}
                />
              )}
            </>
          )}
        </section>
      </div>

      {/* ── Action bar ─────────────────────────────────────────── */}
      {!readOnly && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-4 lg:left-[266px]">
          <div className="card pointer-events-auto flex w-full max-w-[880px] flex-wrap items-center gap-3 px-4 py-3" style={{ boxShadow: "0 12px 34px rgba(15,23,42,.16)" }}>
            <div className="min-w-0 flex-1 text-[12.5px]">
              {errorCount > 0 ? (
                <span className="flex items-center gap-1.5 font-medium text-danger">
                  <AlertCircle size={15} /> {errorCount} thing{errorCount === 1 ? "" : "s"} to fix before this can go out
                </span>
              ) : post.variants.length === 0 ? (
                <span className="text-muted">Pick at least one account.</span>
              ) : status === "READY_FOR_REVIEW" ? (
                <span className="flex items-center gap-1.5 font-medium text-warning">
                  <Clock size={15} /> Waiting for review — edits are fine.
                </span>
              ) : status === "SCHEDULED" && brand.approvalRequired ? (
                <span className="flex items-center gap-1.5 text-ink-2">
                  <RotateCcw size={14} /> Saving changes sends this back for review.
                </span>
              ) : (
                <span className="flex items-center gap-1.5 font-medium text-success">
                  <CheckCircle2 size={15} /> Ready for {post.variants.length} platform{post.variants.length === 1 ? "" : "s"}
                </span>
              )}
            </div>
            <button type="button" className="btn btn-outline" disabled={saving || !post.title.trim()} onClick={() => save("save")}>
              {saving && <LoaderCircle size={15} className="animate-spin" />} {secondaryLabel}
            </button>
            {primary && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={saving || errorCount > 0 || post.variants.length === 0 || !post.title.trim() || (primary.intent === "schedule" && !post.scheduledAt && post.variants.some((v) => !v.publishAt && !(v.status && FROZEN.includes(v.status))))}
                onClick={() => save(primary.intent)}
                title={primary.intent === "schedule" && !post.scheduledAt ? "Pick a publish time first" : undefined}
              >
                {primary.label}
              </button>
            )}
          </div>
        </div>
      )}

      {library && (
        <LibraryModal
          brandId={post.brandId}
          blob={blob}
          kind={library === "thumbnail" ? "IMAGE" : mediaKind}
          multiple={library === "media" && post.contentType === "CAROUSEL"}
          initial={library === "thumbnail" ? (post.thumbnail ? [post.thumbnail] : []) : post.media}
          onClose={() => setLibrary(null)}
          onDone={(assets: LibraryAsset[]) => {
            if (library === "thumbnail") set({ thumbnail: assets[0] ?? null });
            else set({ media: post.contentType === "CAROUSEL" ? assets : assets.slice(0, 1) });
            setLibrary(null);
          }}
        />
      )}
    </div>
  );
}

function VariantPanel({
  variant,
  account,
  post,
  issues,
  disabled,
  tzLabel,
  minTime,
  onChange,
}: {
  variant: EditorVariant;
  account: EditorBrand["accounts"][number];
  post: EditorPost;
  issues: Issue[];
  disabled: boolean;
  tzLabel: string;
  minTime: string;
  onChange: (patch: Partial<EditorVariant>) => void;
}) {
  const p = PLATFORMS[account.platform];
  const formats = formatsFor(account.platform, post.contentType);
  const caption = variant.caption ?? post.baseCaption;
  const yt = p.youtubeFields;
  const textValue = yt ? (variant.description ?? post.baseCaption) : caption;
  const customised = yt ? variant.description !== null : variant.caption !== null;

  return (
    <div className="space-y-4 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <PlatformIcon platform={account.platform} size={22} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold">{account.displayName}</div>
          <div className="text-[11.5px] text-muted">{account.handle ?? p.accountType}</div>
        </div>
        {variant.status && <Pill tone={VARIANT_STATUS[variant.status].tone}>{VARIANT_STATUS[variant.status].label}</Pill>}
        {account.isSimulated && <Pill tone="slate" dot={false}>Sandbox · simulated</Pill>}
      </div>

      {formats.length > 1 && (
        <div>
          <span className="label">Format</span>
          <div className="segmented">
            {formats.map((f) => (
              <button key={f.id} type="button" className="tab" data-active={variant.format === f.id} disabled={disabled} onClick={() => onChange({ format: f.id })}>
                {f.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {yt && (
        <div>
          <label className="label" htmlFor={`t-${variant.accountId}`}>Title</label>
          <input id={`t-${variant.accountId}`} className="input" value={variant.title ?? ""} disabled={disabled} onChange={(e) => onChange({ title: e.target.value })} placeholder={post.title} />
          <div className="mt-1 text-right text-[11px] text-muted">{(variant.title ?? "").length}/{p.titleMax}</div>
        </div>
      )}

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="label mb-0">{yt ? "Description" : "Caption"}</span>
          {customised ? (
            <span className="flex items-center gap-2">
              <Pill tone="violet" dot={false}>Customised</Pill>
              {!disabled && (
                <button type="button" className="text-[12px] font-semibold text-primary" onClick={() => onChange(yt ? { description: null } : { caption: null })}>
                  Use base caption
                </button>
              )}
            </span>
          ) : (
            !disabled && (
              <button type="button" className="text-[12px] font-semibold text-primary" onClick={() => onChange(yt ? { description: post.baseCaption } : { caption: post.baseCaption })}>
                Customise for {p.label}
              </button>
            )
          )}
        </div>
        {customised ? (
          <textarea className="textarea min-h-[120px]" value={textValue} disabled={disabled} onChange={(e) => onChange(yt ? { description: e.target.value } : { caption: e.target.value })} />
        ) : (
          <div className="rounded-[11px] border border-dashed border-line bg-surface-alt px-3.5 py-2.5 text-[12.5px] text-ink-2">
            Using the base caption {post.baseCaption ? "— edits on the left flow through here." : "(empty so far)."}
          </div>
        )}
        <div className="mt-1 text-right text-[11px] text-muted">
          {textValue.length.toLocaleString("en-IN")}/{p.captionMax.toLocaleString("en-IN")}
          {p.hashtagMax ? ` · ${countHashtags(textValue)}/${p.hashtagMax} hashtags` : ""}
        </div>
      </div>

      {yt && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label" htmlFor={`tags-${variant.accountId}`}>Tags</label>
            <input
              id={`tags-${variant.accountId}`}
              className="input"
              disabled={disabled}
              defaultValue={variant.tags.join(", ")}
              onBlur={(e) => onChange({ tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })}
              placeholder="travel, monsoon, weekend getaway"
            />
          </div>
          <div>
            <label className="label" htmlFor={`vis-${variant.accountId}`}>Visibility</label>
            <select id={`vis-${variant.accountId}`} className="select" disabled={disabled} value={variant.visibility ?? "public"} onChange={(e) => onChange({ visibility: e.target.value as EditorVariant["visibility"] })}>
              <option value="public">Public</option>
              <option value="unlisted">Unlisted</option>
              <option value="private">Private</option>
            </select>
          </div>
          <div>
            <span className="label">Made for kids?</span>
            <div className="segmented">
              <button type="button" className="tab" data-active={variant.madeForKids === false} disabled={disabled} onClick={() => onChange({ madeForKids: false })}>
                No
              </button>
              <button type="button" className="tab" data-active={variant.madeForKids === true} disabled={disabled} onClick={() => onChange({ madeForKids: true })}>
                Yes
              </button>
            </div>
          </div>
        </div>
      )}

      <div>
        <label className="label" htmlFor={`at-${variant.accountId}`}>
          Publish time for {p.label} <span className="font-normal text-muted">({tzLabel})</span>
        </label>
        <div className="flex gap-2">
          <input
            id={`at-${variant.accountId}`}
            type="datetime-local"
            className="input"
            min={minTime}
            disabled={disabled}
            value={variant.publishAt ?? post.scheduledAt ?? ""}
            onChange={(e) => onChange({ publishAt: e.target.value || null })}
          />
          {variant.publishAt && !disabled && (
            <button type="button" className="btn btn-outline shrink-0" onClick={() => onChange({ publishAt: null })} title="Use the post's time">
              Reset
            </button>
          )}
        </div>
        <p className="hint">{variant.publishAt ? "Custom time for this platform." : "Same as the post."}</p>
      </div>

      {issues.length > 0 && (
        <ul className="space-y-1.5">
          {issues.map((i, n) => (
            <li key={n} className={cn("flex items-start gap-2 rounded-[10px] px-3 py-2 text-[12.5px]", i.level === "error" ? "bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200" : "bg-[#FFF8EE] text-[#92400E] dark:bg-amber-950/30 dark:text-amber-200")}>
              {i.level === "error" ? <AlertCircle size={14} className="mt-px shrink-0" /> : <AlertTriangle size={14} className="mt-px shrink-0" />}
              {i.message}
            </li>
          ))}
        </ul>
      )}

      <div>
        <div className="eyebrow mb-2">Preview</div>
        <Preview
          platform={account.platform}
          format={variant.format}
          name={account.displayName}
          handle={account.handle}
          caption={yt ? (variant.description ?? post.baseCaption) : caption}
          title={variant.title}
          media={post.media}
          thumbnail={post.thumbnail}
          linkUrl={post.linkUrl}
        />
      </div>

      {p.notes.length > 0 && (
        <ul className="space-y-1 border-t border-line-soft pt-3 text-[11.5px] text-muted">
          {p.notes.map((n) => (
            <li key={n}>• {n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function move<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const next = [...list];
  const j = i + dir;
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

function localNow(tz: string, iso: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}
