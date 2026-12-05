"use client";

import { usePathname } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import { Activity, BarChart3, Bell, Building2, CalendarDays, CheckCheck, FileText, Images, LayoutDashboard, LogOut, Moon, Plus, ScrollText, Share2, Sun, Users } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import { AppShell as AxAppShell } from "@astryxdesign/core/AppShell";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import { Text } from "@astryxdesign/core/Text";
import { TopNav } from "@astryxdesign/core/TopNav";
import { VStack } from "@astryxdesign/core/VStack";
import { Logo } from "@/components/logo";
import { Initials } from "@/components/ui";
import { BrandSwitcher, type SwitcherBrand } from "./brand-switcher";
import { Toaster } from "./toaster";
import { setTheme, signOut } from "@/actions/session";
import { StackItem } from "@astryxdesign/core/Stack";

export type ShellProps = {
  user: { name: string; email: string; roleLabel: string };
  brands: SwitcherBrand[];
  currentBrandId: string | null;
  theme: "light" | "dark";
  unread: number;
  pendingApprovals: number;
  canCreate: boolean;
  canAdmin: boolean;
  isSuperAdmin: boolean;
  children: ReactNode;
};

type NavItem = { href: string; label: string; icon: ReactNode; badge?: number; tag?: string };

export function AppShell(props: ShellProps) {
  const pathname = usePathname();
  const [themePending, startTheme] = useTransition();

  const main: NavItem[] = [
    { href: "/", label: "Dashboard", icon: <Icon icon={LayoutDashboard} size="md" /> },
    { href: "/calendar", label: "Calendar", icon: <Icon icon={CalendarDays} size="md" /> },
    { href: "/posts", label: "Posts", icon: <Icon icon={FileText} size="md" /> },
    { href: "/approvals", label: "Approvals", icon: <Icon icon={CheckCheck} size="md" />, badge: props.pendingApprovals || undefined },
    { href: "/media", label: "Media library", icon: <Icon icon={Images} size="md" /> },
    { href: "/analytics", label: "Analytics", icon: <Icon icon={BarChart3} size="md" />, tag: "Soon" },
  ];
  const workspace: NavItem[] = [
    { href: "/accounts", label: "Social accounts", icon: <Icon icon={Share2} size="md" /> },
    ...(props.canAdmin
      ? [
          { href: "/settings/brands", label: "Brands", icon: <Icon icon={Building2} size="md" /> },
          { href: "/settings/users", label: "Users & roles", icon: <Icon icon={Users} size="md" /> },
          { href: "/settings/audit", label: "Audit log", icon: <Icon icon={ScrollText} size="md" /> },
          { href: "/settings/system", label: "System health", icon: <Icon icon={Activity} size="md" /> },
        ]
      : []),
  ];

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"));
  const item = (n: NavItem) => (
    <SideNavItem
      key={n.href}
      href={n.href}
      label={n.label}
      icon={n.icon}
      isSelected={isActive(n.href)}
      endContent={n.badge ? <Badge variant="blue" label={n.badge} /> : n.tag ? <Badge label={n.tag} /> : undefined}
    />
  );

  const nextTheme = props.theme === "dark" ? "light" : "dark";

  return (
    <AxAppShell
      contentPadding={6}
      sideNav={
        <SideNav
          header={<SideNavHeading heading="LookAround" subheading="Social" headingHref="/" icon={<Logo size={32} />} />}
          footer={
            <HStack gap={3} align="center" padding={2}>
              <Initials name={props.user.name} size={36} />
              <StackItem size="fill"><VStack gap={0}>
                <Text weight="semibold" maxLines={1}>
                  {props.user.name}
                </Text>
                <Text type="supporting" maxLines={1}>
                  {props.user.roleLabel}
                </Text>
              </VStack></StackItem>
              <form action={signOut}>
                <IconButton type="submit" variant="ghost" size="sm" label="Sign out" tooltip="Sign out" icon={<Icon icon={LogOut} size="sm" />} />
              </form>
            </HStack>
          }
        >
          <SideNavSection title="Main" isHeaderHidden>
            {main.map(item)}
          </SideNavSection>
          <SideNavSection title="Workspace">{workspace.map(item)}</SideNavSection>
        </SideNav>
      }
      topNav={
        <TopNav
          startContent={<BrandSwitcher brands={props.brands} currentId={props.currentBrandId} />}
          endContent={
            <HStack gap={2} align="center">
              {props.canCreate && <Button href="/posts/new" variant="primary" label="New post" icon={<Icon icon={Plus} size="sm" />} />}
              <IconButton
                variant="ghost"
                label={`Switch to ${nextTheme} mode`}
                tooltip={`Switch to ${nextTheme} mode`}
                isLoading={themePending}
                icon={props.theme === "dark" ? <Icon icon={Sun} size="sm" /> : <Icon icon={Moon} size="sm" />}
                onClick={() => startTheme(() => setTheme(nextTheme))}
              />
              <Button
                href="/notifications"
                variant="ghost"
                label={`Notifications${props.unread ? ` (${props.unread} unread)` : ""}`}
                icon={<Icon icon={Bell} size="sm" />}
                isIconOnly={!props.unread}
              >
                {props.unread ? (props.unread > 99 ? "99+" : String(props.unread)) : undefined}
              </Button>
            </HStack>
          }
        />
      }
    >
      <Toaster />
      {props.children}
    </AxAppShell>
  );
}
