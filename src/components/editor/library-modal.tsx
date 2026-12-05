"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { FileText } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import { Banner } from "@astryxdesign/core/Banner";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Section } from "@astryxdesign/core/Section";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { listMedia, type LibraryAsset } from "@/actions/media";
import { ACCEPT_ATTR, fmtBytes } from "@/lib/media";
import { useUploader } from "@/components/media/use-uploader";
import { UploadList } from "@/components/media/upload-list";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Center } from "@astryxdesign/core/Center";
import { FileInput } from "@astryxdesign/core/FileInput";
import { SelectableCard } from "@astryxdesign/core/SelectableCard";
import { StackItem } from "@astryxdesign/core/Stack";

/** Pick existing assets from the brand's library, or upload new ones (MED-07). */
export function LibraryModal({
  brandId,
  blob,
  kind,
  multiple,
  initial,
  onClose,
  onDone,
}: {
  brandId: string;
  blob: boolean;
  kind: "IMAGE" | "VIDEO" | "ANY";
  multiple: boolean;
  initial: LibraryAsset[];
  onClose: () => void;
  onDone: (assets: LibraryAsset[]) => void;
}) {
  const [assets, setAssets] = useState<LibraryAsset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  // Whole assets, not ids, so picks survive a search that hides them.
  const [picked, setPicked] = useState<LibraryAsset[]>(initial);
  const pickedIds = picked.map((p) => p.id);
  const [loading, start] = useTransition();

  useEffect(() => {
    let live = true;
    start(async () => {
      const res = await listMedia(brandId, q);
      if (!live) return;
      if (res.ok) setAssets(res.data ?? []);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [brandId, q]);

  const { items, uploadFiles, dismiss } = useUploader({
    brandId,
    blob,
    onUploaded: (a) => {
      setAssets((list) => [a, ...(list ?? [])]);
      if (kind === "ANY" || a.kind === kind) setPicked((p) => (multiple ? [...p, a] : [a]));
    },
  });

  const visible = useMemo(() => (assets ?? []).filter((a) => kind === "ANY" || a.kind === kind), [assets, kind]);
  const toggle = (a: LibraryAsset) => setPicked((p) => (p.some((x) => x.id === a.id) ? p.filter((x) => x.id !== a.id) : multiple ? [...p, a] : [a]));

  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={860} maxHeight="86dvh" padding={0}>
      <DialogHeader title={kind === "VIDEO" ? "Choose a video" : kind === "IMAGE" ? (multiple ? "Choose images" : "Choose an image") : "Choose media"} onOpenChange={(o) => !o && onClose()} />
      <Section padding={4} dividers={["bottom"]}>
        <HStack gap={2} align="center" wrap="wrap">
          <StackItem size="fill">
            <TextInput type="search" label="Search media" isLabelHidden startIcon="search" placeholder="Search by name or tag" value={q} onChange={setQ} />
          </StackItem>
          <FileInput label="Upload" isLabelHidden isMultiple accept={ACCEPT_ATTR} placeholder="Upload files" width={200} value={[]} onChange={(f) => f && uploadFiles(Array.isArray(f) ? f : [f])} />
        </HStack>
      </Section>
      <VStack gap={3} padding={4}>
        <UploadList items={items} onDismiss={dismiss} />
        {error && <Banner status="error" title={error} />}
        {!assets && !error && (
          <Grid columns={{ minWidth: 120, max: 5 }} gap={3}>
            {Array.from({ length: 10 }).map((_, i) => (
              <AspectRatio key={i} ratio={1}>
                <Skeleton index={i} />
              </AspectRatio>
            ))}
          </Grid>
        )}
        {assets && visible.length === 0 && (
          <Center padding={10}>
            <Text color="secondary">{loading ? "Searching…" : q ? "Nothing matches that search." : "No matching media in this brand's library yet. Upload some above."}</Text>
          </Center>
        )}
        <Grid columns={{ minWidth: 120, max: 5 }} gap={3}>
          {visible.map((a) => {
            const on = pickedIds.includes(a.id);
            return (
              <SelectableCard key={a.id} label={a.name} padding={0} isSelected={on} onChange={() => toggle(a)}>
                {a.kind === "IMAGE" || a.kind === "VIDEO" ? (
                  <AspectRatio ratio={1} fit="cover">
                    {a.kind === "IMAGE" ? (
                      // eslint-disable-next-line @next/next/no-img-element -- user media preview
                      <img src={a.url} alt="" />
                    ) : (
                      <video src={a.url} muted preload="metadata" aria-label="Video" />
                    )}
                  </AspectRatio>
                ) : (
                  <Center height={120}>
                    <Icon icon={FileText} size="lg" color="secondary" />
                  </Center>
                )}
                <VStack gap={0} paddingInline={2} paddingBlock={1.5}>
                  <HStack gap={1} align="center">
                    {on && multiple && <Badge variant="blue" label={pickedIds.indexOf(a.id) + 1} />}
                    <Text type="supporting" weight="medium" color="primary" maxLines={1}>
                      {a.name}
                    </Text>
                  </HStack>
                  <Text type="supporting">
                    {a.width && a.height ? `${a.width}×${a.height} · ` : ""}
                    {a.durationSec ? `${Math.round(a.durationSec)}s · ` : ""}
                    {fmtBytes(a.size)}
                  </Text>
                </VStack>
              </SelectableCard>
            );
          })}
        </Grid>
      </VStack>
      <Section padding={4} dividers={["top"]}>
        <HStack justify="between" align="center" gap={3}>
          <Text type="supporting">{picked.length} selected</Text>
          <HStack gap={2}>
            <Button label="Cancel" onClick={onClose} />
            <Button variant="primary" label={`Use ${picked.length > 1 ? `${picked.length} items` : "selection"}`} onClick={() => onDone(picked)} />
          </HStack>
        </HStack>
      </Section>
    </Dialog>
  );
}
