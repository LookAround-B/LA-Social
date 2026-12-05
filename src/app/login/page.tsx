import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { getSessionUser } from "@/lib/auth";
import { LoginForm } from "./login-form";
import { Logo } from "@/components/logo";
import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import { DarkPanel } from "@/components/dark-panel";
import { StackItem } from "@astryxdesign/core/Stack";
import { Token } from "@astryxdesign/core/Token";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Grid } from "@astryxdesign/core/Grid";
import { AppIcon } from "@/components/app-icon";
import { PlatformIcon } from "@/components/ui";

export const metadata: Metadata = { title: "Sign in" };

const FLOW = ["Idea", "Create", "AI assist", "Review", "Schedule", "Publish", "Analyse"];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getSessionUser()) redirect("/");
  const { next } = await searchParams;

  return (
    <Center minHeight="100dvh" padding={6}>
      <Card padding={2} width="100%" maxWidth={1040} elevation="med">
        <Grid columns={{ minWidth: 340, max: 2, repeat: "fit" }} gap={2} align="stretch">
          {/* Sign-in */}
          <VStack gap={10} padding={8} justify="between" height="100%">
            <HStack gap={3} align="center">
              <Logo size={40} />
              <VStack gap={0}>
                <Text type="large" weight="bold">
                  LookAround
                </Text>
                <Text type="supporting" color="accent" weight="semibold">
                  Social
                </Text>
              </VStack>
            </HStack>

            <VStack gap={6}>
              <VStack gap={2}>
                <Heading level={1} type="display-2">
                  Welcome back
                </Heading>
                <Text color="secondary">Sign in to plan, review and publish for every LookAround brand.</Text>
              </VStack>
              <LoginForm next={next ?? "/"} />
            </VStack>

            <HStack gap={2} align="center">
              <AppIcon name="Lock" size="sm" color="secondary" />
              <Text type="supporting">Internal tool · LookAround Private Limited. Your Super Admin manages access.</Text>
            </HStack>
          </VStack>

          {/* Brand panel: dark in both colour modes. */}
          <DarkPanel>
            <Card padding={0} height="100%">
              <VStack height="100%">
                <AspectRatio ratio={16 / 10} fit="cover">
                  {/* eslint-disable-next-line @next/next/no-img-element -- static illustration */}
                  <img src="/login-art.svg" alt="" />
                </AspectRatio>
                <StackItem size="fill">
                  <VStack gap={4} padding={8} justify="end" height="100%">
                    <Text type="supporting" weight="semibold" color="accent">
                      ONE WORKFLOW, EVERY BRAND
                    </Text>
                    <Heading level={2} type="display-3">
                      Write once. Tailor per platform. Publish on time.
                    </Heading>
                    <HStack gap={1.5} wrap="wrap" align="center">
                      {FLOW.map((step, i) => (
                        <HStack key={step} gap={1.5} align="center">
                          <Token size="sm" label={step} />
                          {i < FLOW.length - 1 && <AppIcon name="ChevronRight" size="xsm" color="secondary" />}
                        </HStack>
                      ))}
                    </HStack>
                    <HStack gap={2} align="center">
                      {(["INSTAGRAM", "FACEBOOK", "LINKEDIN", "YOUTUBE"] as const).map((p) => (
                        <PlatformIcon key={p} platform={p} size={20} />
                      ))}
                      <Text type="supporting" color="secondary">
                        Instagram · Facebook · LinkedIn · YouTube
                      </Text>
                    </HStack>
                  </VStack>
                </StackItem>
              </VStack>
            </Card>
          </DarkPanel>
        </Grid>
      </Card>
    </Center>
  );
}
