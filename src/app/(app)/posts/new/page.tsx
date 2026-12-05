import { Card } from "@astryxdesign/core/Card";
import { VStack } from "@astryxdesign/core/VStack";
import { getAppContext } from "@/lib/access";
import { editorBrands } from "@/lib/editor-data";
import { blobEnabled } from "@/lib/media";
import { EmptyState, PageHeader } from "@/components/ui";
import { PostEditor } from "@/components/editor/post-editor";
import { AppIcon } from "@/components/app-icon";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";

export const metadata = { title: "New post" };

export default async function NewPostPage({ searchParams }: { searchParams: Promise<{ date?: string; brand?: string }> }) {
  const ctx = await getAppContext();
  const { date, brand: brandParam } = await searchParams;
  const brands = await editorBrands(ctx);

  if (brands.length === 0) {
    return (
      <Card>
        <EmptyState title="You can't create posts yet" body="You need the Content Manager or Admin role on a brand. Ask an admin to update your access." />
      </Card>
    );
  }

  const brand = brands.find((b) => b.id === brandParam) ?? brands.find((b) => b.id === ctx.brand?.id) ?? brands[0];
  const scheduledAt = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T10:00` : null;

  return (
    <VStack gap={6}>
      <VStack gap={2}>
        <HStack>
          <Button href="/posts" variant="ghost" size="sm" label="Posts" icon={<AppIcon name="ArrowLeft" />} />
        </HStack>
        <PageHeader title="New post" subtitle="Write it once, then tailor it for each platform." />
      </VStack>
      <PostEditor
        brands={brands}
        blob={blobEnabled()}
        readOnly={false}
        nowIso={new Date().toISOString()}
        initial={{
          id: null,
          version: null,
          brandId: brand.id,
          title: "",
          contentType: "IMAGE",
          baseCaption: "",
          linkUrl: "",
          campaign: "",
          notes: "",
          media: [],
          thumbnail: null,
          scheduledAt,
          status: null,
          variants: [],
        }}
      />
    </VStack>
  );
}
