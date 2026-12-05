"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, AlertTriangle, ArrowLeft, ArrowRight, BookOpen, CheckCircle2, Clock, Hash, ImagePlus, Lock, RotateCcw, Sparkles, Trash2, X } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { DateTimeInput, type ISODateTimeString } from "@astryxdesign/core/DateTimeInput";
import { Divider } from "@astryxdesign/core/Divider";
import { Field } from "@astryxdesign/core/Field";
import { Grid, GridSpan } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { IconButton } from "@astryxdesign/core/IconButton";
import { List, ListItem } from "@astryxdesign/core/List";
import { Section } from "@astryxdesign/core/Section";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import type { ContentType } from "@prisma/client";
import { savePost, type PostInputT } from "@/actions/posts";
import type { LibraryAsset } from "@/actions/media";
import { CONTENT_TYPES, PLATFORMS, defaultFormat, formatsFor, supports } from "@/lib/platforms";
import { countHashtags, validateVariant, type Issue } from "@/lib/validation";
import { VARIANT_STATUS } from "@/lib/status";
import { BrandDot, PlatformIcon, Pill } from "@/components/ui";
import { LibraryModal } from "./library-modal";
import { Preview } from "./preview";
import type { EditorBrand, EditorPost, EditorVariant } from "./types";
import { toast } from "@/lib/toast";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { StackItem } from "@astryxdesign/core/Stack";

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
    <VStack gap={4}>
      {readOnly && readOnlyReason && <Banner status="info" icon={<Icon icon={Lock} size="sm" />} title={readOnlyReason} />}

      {/* ── Action bar (top, so it is always in reach) ─────────────── */}
      {!readOnly && (
            <Card padding={3}>
              <HStack gap={3} align="center" wrap="wrap">
                <StackItem size="fill">
                  {errorCount > 0 ? (
                    <HStack gap={1.5} align="center">
                      <Icon icon={AlertCircle} size="sm" color="error" />
                      <Text weight="medium">
                        {errorCount} thing{errorCount === 1 ? "" : "s"} to fix before this can go out
                      </Text>
                    </HStack>
                  ) : post.variants.length === 0 ? (
                    <Text color="secondary">Pick at least one account.</Text>
                  ) : status === "READY_FOR_REVIEW" ? (
                    <HStack gap={1.5} align="center">
                      <Icon icon={Clock} size="sm" color="warning" />
                      <Text weight="medium">
                        Waiting for review — edits are fine.
                      </Text>
                    </HStack>
                  ) : status === "SCHEDULED" && brand.approvalRequired ? (
                    <HStack gap={1.5} align="center">
                      <Icon icon={RotateCcw} size="sm" color="secondary" />
                      <Text color="secondary">Saving changes sends this back for review.</Text>
                    </HStack>
                  ) : (
                    <HStack gap={1.5} align="center">
                      <Icon icon={CheckCircle2} size="sm" color="success" />
                      <Text weight="medium">
                        Ready for {post.variants.length} platform{post.variants.length === 1 ? "" : "s"}
                      </Text>
                    </HStack>
                  )}
                </StackItem>
                <Button label={secondaryLabel} isLoading={saving} isDisabled={!post.title.trim()} onClick={() => save("save")} />
                {primary && (
                  <Button
                    variant="primary"
                    label={primary.label}
                    isDisabled={
                      saving ||
                      errorCount > 0 ||
                      post.variants.length === 0 ||
                      !post.title.trim() ||
                      (primary.intent === "schedule" && !post.scheduledAt && post.variants.some((v) => !v.publishAt && !(v.status && FROZEN.includes(v.status))))
                    }
                    tooltip={primary.intent === "schedule" && !post.scheduledAt ? "Pick a publish time first" : undefined}
                    onClick={() => save(primary.intent)}
                  />
                )}
              </HStack>
            </Card>
      )}


      <Grid columns={{ minWidth: 480, max: 2 }} gap={4} align="start">
        {/* ── Compose ─────────────────────────────────────────── */}
        <Card>
          <VStack gap={5}>
            <Grid columns={{ minWidth: 220, max: 2 }} gap={4}>
              <TextInput
                label="Working title"
                description="Internal only — never published."
                value={post.title}
                isDisabled={disabled}
                onChange={(title) => set({ title: title.slice(0, 140) })}
                placeholder="e.g. Monsoon escapes — hero carousel"
              />
              {isNew && brands.length > 1 ? (
                <Selector
                  label="Brand"
                  description={brand.approvalRequired ? "Needs approval before it can be scheduled." : "No approval step for this brand."}
                  value={post.brandId}
                  onChange={(v) => v && changeBrand(v)}
                  options={brands.map((b) => ({ value: b.id, label: b.name }))}
                />
              ) : (
                <Field label="Brand" inputID="brand" description={brand.approvalRequired ? "Needs approval before it can be scheduled." : "No approval step for this brand."}>
                  <HStack gap={2} align="center" paddingBlock={2}>
                    <BrandDot color={brand.color} />
                    <Text id="brand">{brand.name}</Text>
                  </HStack>
                </Field>
              )}
            </Grid>

            <Field label="What are you posting?" inputID="content-type" isGroupLabel>
              <SegmentedControl label="What are you posting?" value={post.contentType} isDisabled={disabled} onChange={(v) => changeType(v as ContentType)}>
                {CONTENT_TYPES.map((t) => (
                  <SegmentedControlItem key={t.id} value={t.id} label={t.label} />
                ))}
              </SegmentedControl>
            </Field>

            <Field label="Publish to" inputID="publish-to" isGroupLabel>
              {brand.accounts.length === 0 ? (
                <Banner
                  status="info"
                  title={
                    <>
                      {brand.name} has no connected accounts yet. An admin can add them under <strong>Social accounts</strong>.
                    </>
                  }
                />
              ) : (
                <HStack gap={2} wrap="wrap">
                  {brand.accounts.map((a) => {
                    const on = post.variants.some((v) => v.accountId === a.id);
                    const ok = supports(a.platform, post.contentType);
                    const frozen = post.variants.find((v) => v.accountId === a.id)?.status;
                    return (
                      <ToggleButton
                        key={a.id}
                        label={a.displayName}
                        isPressed={on}
                        isDisabled={disabled || (!ok && !on) || a.status === "DISCONNECTED" || (!!frozen && FROZEN.includes(frozen))}
                        onPressedChange={() => toggleAccount(a.id)}
                        tooltip={!ok ? `${PLATFORMS[a.platform].label} can't publish ${post.contentType.toLowerCase()} posts` : a.displayName}
                        icon={<PlatformIcon platform={a.platform} size={20} />}
                      >
                        <HStack as="span" gap={1.5} align="center">
                          <Text maxLines={1}>{a.displayName}</Text>
                          {a.isSimulated && <Badge label="Sandbox" />}
                          {a.status === "NEEDS_RECONNECTION" && <Icon icon={AlertTriangle} size="xsm" color="warning" />}
                          {on && <Icon icon={CheckCircle2} size="sm" color="accent" />}
                        </HStack>
                      </ToggleButton>
                    );
                  })}
                </HStack>
              )}
            </Field>

            {needsMedia && (
              <VStack gap={2}>
                <HStack justify="between" align="center">
                  <Text weight="semibold">{post.contentType === "VIDEO" ? "Video" : post.contentType === "CAROUSEL" ? "Images (in order)" : "Image"}</Text>
                  {post.media.length > 0 && !disabled && <Button size="sm" variant="ghost" label="Change" onClick={() => setLibrary("media")} />}
                </HStack>
                {post.media.length === 0 ? (
<ClickableCard label="Add media from library or upload" variant="muted" isDisabled={disabled} onClick={() => setLibrary("media")} padding={8}>
                    <VStack gap={1.5} align="center">
                      <Icon icon={ImagePlus} size="lg" color="accent" />
                      <Text weight="semibold">Add from library or upload</Text>
                      <Text type="supporting">{post.contentType === "VIDEO" ? "MP4, MOV or WebM" : "JPG, PNG, WebP or GIF"}</Text>
                    </VStack>
                  </ClickableCard>
                ) : (
                  <HStack gap={2} wrap="wrap">
                    {post.media.map((m, i) => (
                      <VStack key={m.id} gap={1} width={92}>
                        <Card padding={0}>
                          <AspectRatio ratio={1} fit="cover">
                            {m.kind === "IMAGE" ? (
                              // eslint-disable-next-line @next/next/no-img-element -- user media preview
                              <img src={m.url} alt={m.name} />
                            ) : (
                              <video src={m.url} muted preload="metadata" aria-label={m.name} />
                            )}
                          </AspectRatio>
                        </Card>
                        {!disabled && (
                          <HStack justify="between">
                            <IconButton size="sm" label="Move left" icon={<Icon icon={ArrowLeft} size="xsm" />} isDisabled={i === 0} onClick={() => set({ media: move(post.media, i, -1) })} />
                            <IconButton size="sm" variant="destructive" label="Remove" icon={<Icon icon={Trash2} size="xsm" />} onClick={() => set({ media: post.media.filter((x) => x.id !== m.id) })} />
                            <IconButton size="sm" label="Move right" icon={<Icon icon={ArrowRight} size="xsm" />} isDisabled={i === post.media.length - 1} onClick={() => set({ media: move(post.media, i, 1) })} />
                          </HStack>
                        )}
                      </VStack>
                    ))}
                    {post.contentType === "CAROUSEL" && !disabled && (
<IconButton label="Add images" size="lg" icon={<Icon icon={ImagePlus} size="md" />} onClick={() => setLibrary("media")} />
                    )}
                  </HStack>
                )}
                {post.contentType === "VIDEO" && post.variants.some((v) => accountById.get(v.accountId)?.platform === "YOUTUBE") && (
                  <HStack gap={3} align="center">
                    <Text type="supporting">YouTube thumbnail:</Text>
                    {post.thumbnail ? (
                      <HStack gap={2} align="center">
                        <VStack width={64}>
                          <AspectRatio ratio={16 / 9} fit="cover">
                            {/* eslint-disable-next-line @next/next/no-img-element -- user media preview */}
                            <img src={post.thumbnail.url} alt="" />
                          </AspectRatio>
                        </VStack>
                        {!disabled && <IconButton variant="ghost" size="sm" label="Remove thumbnail" icon={<Icon icon={X} size="sm" />} onClick={() => set({ thumbnail: null })} />}
                      </HStack>
                    ) : (
                      <Button size="sm" label="Choose image" isDisabled={disabled} onClick={() => setLibrary("thumbnail")} />
                    )}
                  </HStack>
                )}
              </VStack>
            )}

            {post.contentType === "LINK" && <TextInput label="Link" type="url" value={post.linkUrl} isDisabled={disabled} onChange={(linkUrl) => set({ linkUrl })} placeholder="https://golookaround.com/…" />}

            <VStack gap={1.5}>
              <HStack gap={2} justify="between" align="center" wrap="wrap">
                <Text weight="semibold">Caption</Text>
                <HStack gap={1.5} align="center">
                  {brand.defaultHashtags.length > 0 && !disabled && (
                    <Button
                      size="sm"
                      variant="ghost"
                      label="Brand hashtags"
                      icon={<Icon icon={Hash} size="xsm" />}
                      onClick={() => set({ baseCaption: `${post.baseCaption.trimEnd()}\n\n${brand.defaultHashtags.join(" ")}`.trimStart() })}
                    />
                  )}
                  <Button size="sm" variant="ghost" label="AI assist" icon={<Icon icon={Sparkles} size="xsm" />} isDisabled tooltip="AI caption help arrives in a later phase (AI-01, AI-02)" endContent={<Badge label="Soon" />} />
                </HStack>
              </HStack>
              <TextArea
                label="Caption"
                isLabelHidden
                rows={6}
                value={post.baseCaption}
                isDisabled={disabled}
                onChange={(baseCaption) => set({ baseCaption })}
                placeholder="Write once here. Each platform uses this unless you customise it on the right."
              />
              <HStack justify="between">
                <Text type="supporting">
                  {hashtagCount} hashtag{hashtagCount === 1 ? "" : "s"}
                </Text>
                <Text type="supporting">{post.baseCaption.length.toLocaleString("en-IN")} characters</Text>
              </HStack>
            </VStack>

            {brand.guidelines && (
              <Card variant="muted" padding={3}>
                <Collapsible
                  defaultIsOpen={false}
                  trigger={
                    <HStack gap={2} align="center">
                      <Icon icon={BookOpen} size="sm" color="accent" />
                      <Text weight="semibold">{brand.name} guidelines</Text>
                    </HStack>
                  }
                >
                  <VStack gap={0} paddingBlockStart={2}>
                    {brand.guidelines.split("\n").map((line, n) => (
                      <Text key={n} color="secondary" display="block">
                        {line || "\u00a0"}
                      </Text>
                    ))}
                  </VStack>
                </Collapsible>
              </Card>
            )}

            <Grid columns={{ minWidth: 240, max: 2 }} gap={4}>
              <DateTimeInput
                label={`Publish time (${brand.tzLabel})`}
                description="Each platform can have its own time on the right."
                value={(post.scheduledAt ?? undefined) as ISODateTimeString | undefined}
                min={minTime as ISODateTimeString}
                isDisabled={disabled}
                hasClear
                onChange={(v) => set({ scheduledAt: v ?? null })}
              />
              <VStack gap={1.5}>
                <TextInput
                  label="Campaign"
                  isOptional
                  description="Groups results later."
                  value={post.campaign}
                  isDisabled={disabled}
                  onChange={(campaign) => set({ campaign: campaign.slice(0, 80) })}
                />
                {!disabled && brand.campaigns.length > 0 && (
                  <HStack gap={1} wrap="wrap">
                    {brand.campaigns.map((c) => (
                      <Token key={c} size="sm" label={c} onClick={() => set({ campaign: c })} />
                    ))}
                  </HStack>
                )}
              </VStack>
            </Grid>

            <TextArea label="Notes for the team" rows={2} value={post.notes} isDisabled={disabled} onChange={(notes) => set({ notes })} placeholder="Context for reviewers. Never published." />
          </VStack>
        </Card>

        {/* ── Per platform ───────────────────────────────────── */}
        <Card padding={0}>
          {post.variants.length === 0 ? (
            <VStack align="center" justify="center" gap={2} padding={8} minHeight={300} height="100%">
              <HStack gap={1.5}>
                {(["INSTAGRAM", "FACEBOOK", "LINKEDIN", "YOUTUBE"] as const).map((p) => (
                  <PlatformIcon key={p} platform={p} size={28} />
                ))}
              </HStack>
              <Text weight="semibold">Pick where this goes</Text>
              <VStack maxWidth={320}>
                <Text color="secondary" justify="center">
                  Choose accounts under “Publish to”. Each one gets a tab here to tailor its caption, check limits and preview it.
                </Text>
              </VStack>
            </VStack>
          ) : (
            <>
              <Section padding={0} paddingInline={3} dividers={["bottom"]}>
                <TabList value={tab ?? ""} onChange={setTab}>
                  {post.variants.map((v) => {
                    const a = accountById.get(v.accountId);
                    if (!a) return null;
                    const errs = issues[v.accountId]?.filter((i) => i.level === "error").length ?? 0;
                    return (
                      <Tab
                        key={v.accountId}
                        value={v.accountId}
                        label={a.displayName}
                        icon={<PlatformIcon platform={a.platform} size={18} />}
                        endContent={errs > 0 ? <Badge variant="error" label={errs} /> : v.status && FROZEN.includes(v.status) ? undefined : <Icon icon={CheckCircle2} size="xsm" color="success" />}
                      />
                    );
                  })}
                </TabList>
              </Section>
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
        </Card>
      </Grid>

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
    </VStack>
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
  const [tags, setTags] = useState(variant.tags.join(", "));

  return (
    <VStack gap={4} padding={5}>
      <HStack gap={2} align="center" wrap="wrap">
        <PlatformIcon platform={account.platform} size={22} />
        <StackItem size="fill"><VStack gap={0}>
          <Text weight="semibold" maxLines={1}>
            {account.displayName}
          </Text>
          <Text type="supporting">{account.handle ?? p.accountType}</Text>
        </VStack></StackItem>
        {variant.status && <Pill tone={VARIANT_STATUS[variant.status].tone}>{VARIANT_STATUS[variant.status].label}</Pill>}
        {account.isSimulated && <Pill tone="slate">Sandbox · simulated</Pill>}
      </HStack>

      {formats.length > 1 && (
        <Field label="Format" inputID={`format-${variant.accountId}`} isGroupLabel>
          <SegmentedControl label="Format" value={variant.format} isDisabled={disabled} onChange={(format) => onChange({ format })}>
            {formats.map((f) => (
              <SegmentedControlItem key={f.id} value={f.id} label={f.label} />
            ))}
          </SegmentedControl>
        </Field>
      )}

      {yt && (
        <VStack gap={1}>
          <TextInput label="Title" value={variant.title ?? ""} isDisabled={disabled} onChange={(title) => onChange({ title })} placeholder={post.title} />
          <Text type="supporting" justify="end" display="block">
            {(variant.title ?? "").length}/{p.titleMax}
          </Text>
        </VStack>
      )}

      <VStack gap={1.5}>
        <HStack justify="between" align="center" gap={2} wrap="wrap">
          <Text weight="semibold">{yt ? "Description" : "Caption"}</Text>
          {customised ? (
            <HStack gap={2} align="center">
              <Pill tone="violet">Customised</Pill>
              {!disabled && <Button size="sm" variant="ghost" label="Use base caption" onClick={() => onChange(yt ? { description: null } : { caption: null })} />}
            </HStack>
          ) : (
            !disabled && <Button size="sm" variant="ghost" label={`Customise for ${p.label}`} onClick={() => onChange(yt ? { description: post.baseCaption } : { caption: post.baseCaption })} />
          )}
        </HStack>
        {customised ? (
          <TextArea label={yt ? "Description" : "Caption"} isLabelHidden rows={5} value={textValue} isDisabled={disabled} onChange={(v) => onChange(yt ? { description: v } : { caption: v })} />
        ) : (
          <Card variant="muted" padding={3}>
            <Text type="supporting">Using the base caption {post.baseCaption ? "— edits on the left flow through here." : "(empty so far)."}</Text>
          </Card>
        )}
        <Text type="supporting" justify="end" display="block">
          {textValue.length.toLocaleString("en-IN")}/{p.captionMax.toLocaleString("en-IN")}
          {p.hashtagMax ? ` · ${countHashtags(textValue)}/${p.hashtagMax} hashtags` : ""}
        </Text>
      </VStack>

      {yt && (
        <Grid columns={{ minWidth: 200, max: 2 }} gap={3}>
          <GridSpan columns="full">
            <TextInput
              label="Tags"
              isDisabled={disabled}
              value={tags}
              onChange={(v) => {
                setTags(v);
                onChange({ tags: v.split(",").map((t) => t.trim()).filter(Boolean) });
              }}
              placeholder="travel, monsoon, weekend getaway"
            />
          </GridSpan>
          <Selector
            label="Visibility"
            isDisabled={disabled}
            value={variant.visibility ?? "public"}
            onChange={(v) => v && onChange({ visibility: v as EditorVariant["visibility"] })}
            options={[
              { value: "public", label: "Public" },
              { value: "unlisted", label: "Unlisted" },
              { value: "private", label: "Private" },
            ]}
          />
          <Field label="Made for kids?" inputID={`kids-${variant.accountId}`} isGroupLabel>
            <SegmentedControl label="Made for kids?" value={variant.madeForKids === null ? "" : variant.madeForKids ? "yes" : "no"} isDisabled={disabled} onChange={(v) => onChange({ madeForKids: v === "yes" })}>
              <SegmentedControlItem value="no" label="No" />
              <SegmentedControlItem value="yes" label="Yes" />
            </SegmentedControl>
          </Field>
        </Grid>
      )}

      <HStack gap={2} align="end">
        <StackItem size="fill">
          <DateTimeInput
            label={`Publish time for ${p.label} (${tzLabel})`}
            description={variant.publishAt ? "Custom time for this platform." : "Same as the post."}
            value={(variant.publishAt ?? post.scheduledAt ?? undefined) as ISODateTimeString | undefined}
            min={minTime as ISODateTimeString}
            isDisabled={disabled}
            onChange={(v) => onChange({ publishAt: v ?? null })}
          />
        </StackItem>
        {variant.publishAt && !disabled && <Button label="Reset" tooltip="Use the post's time" onClick={() => onChange({ publishAt: null })} />}
      </HStack>

      {issues.length > 0 && (
        <VStack gap={1.5}>
          {issues.map((i, n) => (
            <Banner key={n} status={i.level === "error" ? "error" : "warning"} title={i.message} />
          ))}
        </VStack>
      )}

      <VStack gap={2}>
        <Text type="supporting" weight="semibold">
          Preview
        </Text>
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
      </VStack>

      {p.notes.length > 0 && (
        <>
          <Divider />
          <List listStyle="disc" density="compact">
            {p.notes.map((n) => (
              <ListItem key={n} label={<Text type="supporting">{n}</Text>} />
            ))}
          </List>
        </>
      )}
    </VStack>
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
