"use client";

import { CheckCircle2 } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { HStack } from "@astryxdesign/core/HStack";
import { IconButton } from "@astryxdesign/core/IconButton";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { UploadItem } from "./use-uploader";
import { StackItem } from "@astryxdesign/core/Stack";

export function UploadList({ items, onDismiss }: { items: UploadItem[]; onDismiss: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <VStack gap={2}>
      {items.map((i) =>
        i.error ? (
          <Banner key={i.id} status="error" title={i.name} description={i.error} isDismissable onDismiss={() => onDismiss(i.id)} />
        ) : (
          <Card key={i.id} padding={3}>
            <HStack gap={3} align="center">
              <StackItem size="fill"><VStack gap={1.5}>
                <HStack gap={2} align="center">
                  <Text weight="medium" maxLines={1}>
                    {i.name}
                  </Text>
                  {i.done && <Icon icon={CheckCircle2} size="sm" color="success" />}
                </HStack>
                {!i.done && <ProgressBar label={`Uploading ${i.name}`} isLabelHidden value={i.progress} />}
              </VStack></StackItem>
              {i.done && <IconButton variant="ghost" size="sm" label="Dismiss" icon="close" onClick={() => onDismiss(i.id)} />}
            </HStack>
          </Card>
        ),
      )}
    </VStack>
  );
}
