"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { FileText, Folder, FolderPlus, Images, Trash2 } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type { MediaKind, PostStatus } from "@prisma/client";
import { createFolder, deleteAsset, updateAsset } from "@/actions/media";
import { ACCEPT_ATTR, fmtBytes } from "@/lib/media";
import { POST_STATUS } from "@/lib/status";
import { toast } from "@/lib/toast";
import { BrandDot, EmptyState, StatusPill } from "@/components/ui";
import { SearchBox } from "@/components/search-box";
import { useUploader } from "./use-uploader";
import { UploadList } from "./upload-list";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Center } from "@astryxdesign/core/Center";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { FileInput } from "@astryxdesign/core/FileInput";
import { StackItem } from "@astryxdesign/core/Stack";

export type MediaRow = {
  id: string;
  name: string;
  url: string;
  kind: MediaKind;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  tags: string[];
  createdAt: string;
  brandId: string;
  brandName: string;
  brandColor: string;
  uploader: string;
  folderId: string | null;
  canEdit: boolean;
  usages: { id: string; title: string; status: PostStatus }[];
};

type FolderRow = { id: string; name: string; brandId: string; brandName: string; count: number };

export function MediaLibrary({
  rows,
  folders,
  uploadBrands,
  blob,
  filters,
  showBrand,
}: {
  rows: MediaRow[];
  folders: FolderRow[];
  uploadBrands: { id: string; name: string }[];
  blob: boolean;
  filters: { q: string; kind: MediaKind | null; folder: string | null };
  showBrand: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null);
  const [uploadBrand, setUploadBrand] = useState(uploadBrands[0]?.id ?? "");
  const onUploaded = useCallback(() => router.refresh(), [router]);
  const currentFolder = folders.find((f) => f.id === filters.folder);
  const { items, uploadFiles, dismiss } = useUploader({
    brandId: uploadBrand,
    blob,
    folderId: currentFolder && currentFolder.brandId === uploadBrand ? currentFolder.id : null,
    onUploaded,
  });
  const sel = rows.find((r) => r.id === selected) ?? null;

  const href = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { q: filters.q || null, kind: filters.kind, folder: filters.folder, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/media?${s}` : "/media";
  };

  return (
    <HStack gap={4} align="start">
      <VStack gap={4} width={224}>
        <Card padding={1}>
          <List density="compact">
            <ListItem href={href({ folder: null })} isSelected={!filters.folder} startContent={<Icon icon={Images} size="sm" />} label="All media" />
            {folders.map((f) => (
              <ListItem key={f.id} href={href({ folder: f.id })} isSelected={filters.folder === f.id} startContent={<Icon icon={Folder} size="sm" />} label={f.name} endContent={<Text type="supporting">{f.count}</Text>} />
            ))}
          </List>
          {uploadBrand && <NewFolder brandId={uploadBrand} />}
        </Card>
        <Card padding={1}>
          <List density="compact">
            {([null, "IMAGE", "VIDEO", "PDF"] as const).map((k) => (
              <ListItem key={k ?? "all"} href={href({ kind: k })} isSelected={filters.kind === k} label={k === null ? "All types" : k === "IMAGE" ? "Images" : k === "VIDEO" ? "Videos" : "Documents"} />
            ))}
          </List>
        </Card>
      </VStack>

      <StackItem size="fill">
        <VStack gap={4}>
          <HStack gap={3} align="center" wrap="wrap">
            <StackItem size="fill">
              <form action="/media">
                {filters.kind && <input type="hidden" name="kind" value={filters.kind} />}
                {filters.folder && <input type="hidden" name="folder" value={filters.folder} />}
                <SearchBox name="q" defaultValue={filters.q} label="Search media" placeholder="Search by name or tag" />
              </form>
            </StackItem>
            {uploadBrands.length > 1 && (
              <Selector
                label="Upload to brand"
                isLabelHidden
                width={220}
                value={uploadBrand}
                onChange={(v) => v && setUploadBrand(v)}
                options={uploadBrands.map((b) => ({ value: b.id, label: `Upload to ${b.name}` }))}
              />
            )}
          </HStack>

          {uploadBrands.length > 0 && (
            <FileInput
              label="Upload media"
              isLabelHidden
              mode="dropzone"
              isMultiple
              accept={ACCEPT_ATTR}
              placeholder="Drop files here or choose files. Large videos go straight to storage."
              value={[]}
              onChange={(f) => f && uploadFiles(Array.isArray(f) ? f : [f])}
            />
          )}

          <UploadList items={items} onDismiss={dismiss} />

          <Card minHeight={320}>
            {rows.length === 0 ? (
              <EmptyState
                icon={<Icon icon={Images} size="lg" />}
                title={filters.q || filters.kind || filters.folder ? "Nothing matches" : "No media yet"}
                body={uploadBrands.length ? "Upload files above to start this library." : undefined}
              />
            ) : (
              <Grid columns={{ minWidth: 150, max: 5 }} gap={3}>
                {rows.map((r) => (
                  <ClickableCard key={r.id} label={r.name} padding={0} variant={selected === r.id ? "blue" : "default"} onClick={() => setSelected(r.id)}>
                    <Thumb row={r} />
                    <VStack gap={0.5} paddingInline={2} paddingBlock={2}>
                      <Text type="supporting" weight="semibold" color="primary" maxLines={1}>
                        {r.name}
                      </Text>
                      <HStack gap={1} align="center">
                        {showBrand && <BrandDot color={r.brandColor} size={6} />}
                        <Text type="supporting" maxLines={1}>
                          {showBrand && `${r.brandName} · `}
                          {r.durationSec ? `${Math.round(r.durationSec)}s · ` : ""}
                          {fmtBytes(r.size)}
                          {r.usages.length > 0 && ` · used ${r.usages.length}×`}
                        </Text>
                      </HStack>
                    </VStack>
                  </ClickableCard>
                ))}
              </Grid>
            )}
          </Card>
        </VStack>
      </StackItem>

      <Drawer isOpen={!!sel} onOpenChange={(o) => !o && setSelected(null)} label={sel?.name ?? "Media details"} width={400}>
        {sel && <Details key={sel.id} row={sel} folders={folders.filter((f) => f.brandId === sel.brandId)} onClose={() => setSelected(null)} />}
      </Drawer>
    </HStack>
  );
}

function Thumb({ row }: { row: MediaRow }) {
  if (row.kind === "PDF")
    return (
      <Center height={150}>
        <Icon icon={FileText} size="lg" color="secondary" />
      </Center>
    );
  return (
    <AspectRatio ratio={1} fit="cover">
      {row.kind === "IMAGE" ? (
        // eslint-disable-next-line @next/next/no-img-element -- user media preview
        <img src={row.url} alt="" loading="lazy" />
      ) : (
        <video src={row.url} muted preload="metadata" aria-label="Video" />
      )}
    </AspectRatio>
  );
}

function NewFolder({ brandId }: { brandId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  if (!open)
    return (
      <List density="compact">
        <ListItem onClick={() => setOpen(true)} startContent={<Icon icon={FolderPlus} size="sm" color="accent" />} label={<Text color="accent">New folder</Text>} />
      </List>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createFolder(brandId, name);
          if (!r.ok) toast(r.error, false);
          else {
            setName("");
            setOpen(false);
            router.refresh();
          }
        });
      }}
    >
      <HStack gap={1.5} padding={1.5} align="center">
        <TextInput label="Folder name" isLabelHidden size="sm" hasAutoFocus value={name} onChange={setName} placeholder="Folder name" isDisabled={pending} />
        <Button type="submit" size="sm" label="Add" isLoading={pending} isDisabled={!name.trim()} />
      </HStack>
    </form>
  );
}

function Details({ row, folders, onClose }: { row: MediaRow; folders: FolderRow[]; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(row.name);
  const [tags, setTags] = useState(row.tags.join(", "));
  const [folderId, setFolderId] = useState(row.folderId ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await updateAsset(row.id, { name, tags: tags.split(","), folderId: folderId || null });
      if (!r.ok) toast(r.error, false);
      else {
        toast("Saved.");
        router.refresh();
      }
    });
  const remove = () =>
    start(async () => {
      const r = await deleteAsset(row.id);
      setConfirmDelete(false);
      if (!r.ok) toast(r.error, false);
      else {
        toast(r.message ?? "Deleted.");
        onClose();
        router.refresh();
      }
    });

  return (
    <VStack gap={4}>
      <DrawerHeader title={row.name} onOpenChange={(o) => !o && onClose()} />
      <VStack gap={4} paddingInline={5} paddingBlockEnd={5}>
        <Card padding={0}>
          {row.kind === "VIDEO" || row.kind === "IMAGE" ? (
            <AspectRatio ratio={row.width && row.height ? Math.max(row.width / row.height, 1) : 16 / 9} fit="contain">
              {row.kind === "VIDEO" ? (
                <video src={row.url} controls />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- user media preview
                <img src={row.url} alt="" />
              )}
            </AspectRatio>
          ) : (
            <HStack justify="center" align="center" height={128}>
              <Button href={row.url} target="_blank" rel="noreferrer" variant="ghost" label="Open document" icon={<Icon icon={FileText} size="md" />} />
            </HStack>
          )}
        </Card>
        <MetadataList label={{ width: 110 }}>
          <MetadataListItem label="Brand">
            <HStack as="span" gap={1.5} align="center">
              <BrandDot color={row.brandColor} size={7} /> {row.brandName}
            </HStack>
          </MetadataListItem>
          <MetadataListItem label="Type">{row.mime}</MetadataListItem>
          <MetadataListItem label="Size">{fmtBytes(row.size)}</MetadataListItem>
          {row.width && row.height ? (
            <MetadataListItem label="Dimensions">
              {row.width}×{row.height}
            </MetadataListItem>
          ) : null}
          {row.durationSec != null ? <MetadataListItem label="Duration">{row.durationSec.toFixed(1)}s</MetadataListItem> : null}
          <MetadataListItem label="Uploaded">
            {new Date(row.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} · {row.uploader}
          </MetadataListItem>
        </MetadataList>

        {row.canEdit && (
          <>
            <Divider />
            <VStack gap={3}>
              <TextInput label="Name" value={name} onChange={setName} />
              <TextInput label="Tags" value={tags} onChange={setTags} placeholder="monsoon, campaign" />
              <Selector label="Folder" value={folderId} onChange={(v) => setFolderId(v ?? "")} options={[{ value: "", label: "No folder" }, ...folders.map((f) => ({ value: f.id, label: f.name }))]} />
              <Button variant="primary" width="100%" label="Save" isLoading={pending} onClick={save} />
            </VStack>
          </>
        )}

        <Divider />
        <VStack gap={2}>
          <Text type="supporting" weight="semibold">
            Used in
          </Text>
          {row.usages.length === 0 ? (
            <Text type="supporting">Not used in any post yet.</Text>
          ) : (
            <List density="compact" edge="flush">
              {row.usages.map((u) => (
                <ListItem key={u.id} label={<Link href={`/posts/${u.id}`} color="primary">{u.title}</Link>} endContent={<StatusPill status={POST_STATUS[u.status]} />} />
              ))}
            </List>
          )}
        </VStack>

        {row.canEdit && <Button variant="destructive" width="100%" label="Delete" icon={<Icon icon={Trash2} size="sm" />} isDisabled={pending} onClick={() => setConfirmDelete(true)} />}
      </VStack>
      <AlertDialog
        isOpen={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${row.name}?`}
        description="This can't be undone."
        actionLabel="Delete"
        isActionLoading={pending}
        onAction={remove}
      />
    </VStack>
  );
}
