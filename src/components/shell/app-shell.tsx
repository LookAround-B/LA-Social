"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CheckCheck,
  FileText,
  Images,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  ScrollText,
  Share2,
  Sun,
  Users,
  X,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { Initials, cn } from "@/components/ui";
import { BrandSwitcher, type SwitcherBrand } from "./brand-switcher";
import { Toaster } from "./toaster";
import { setTheme, signOut } from "@/actions/session";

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
  // The drawer is open only on the path it was opened on, so navigating closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (v: boolean) => setOpenOn(v ? pathname : null);

  const main: NavItem[] = [
    { href: "/", label: "Dashboard", icon: <LayoutDashboard size={18} /> },
    { href: "/calendar", label: "Calendar", icon: <CalendarDays size={18} /> },
    { href: "/posts", label: "Posts", icon: <FileText size={18} /> },
    { href: "/approvals", label: "Approvals", icon: <CheckCheck size={18} />, badge: props.pendingApprovals || undefined },
    { href: "/media", label: "Media library", icon: <Images size={18} /> },
    { href: "/analytics", label: "Analytics", icon: <BarChart3 size={18} />, tag: "Soon" },
  ];
  const workspace: NavItem[] = [
    { href: "/accounts", label: "Social accounts", icon: <Share2 size={18} /> },
    ...(props.canAdmin
      ? [
          { href: "/settings/brands", label: "Brands", icon: <Building2 size={18} /> },
          { href: "/settings/users", label: "Users & roles", icon: <Users size={18} /> },
          { href: "/settings/audit", label: "Audit log", icon: <ScrollText size={18} /> },
          { href: "/settings/system", label: "System health", icon: <Activity size={18} /> },
        ]
      : []),
  ];

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"));

  return (
    <div className="flex min-h-screen overflow-x-clip">
      <Toaster />
      {open && <div className="fixed inset-0 z-40 bg-black/30 lg:hidden" onClick={() => setOpen(false)} />}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[266px] shrink-0 flex-col border-r border-line bg-surface-alt transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center gap-3 px-[22px] pb-4 pt-[22px]">
          <Logo />
          <div className="min-w-0">
            <div className="text-[15.5px] font-bold leading-tight tracking-[-0.3px]">LookAround</div>
            <div className="text-[10.5px] font-semibold uppercase tracking-[1.5px] text-primary">Social</div>
          </div>
          <button className="btn btn-ghost btn-icon ml-auto lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3.5 pb-4 pt-1.5">
          {main.map((n) => (
            <NavLink key={n.href} item={n} active={isActive(n.href)} />
          ))}
          <div className="eyebrow mt-5 px-[13px] pb-2">Workspace</div>
          {workspace.map((n) => (
            <NavLink key={n.href} item={n} active={isActive(n.href)} />
          ))}
        </nav>

        <div className="border-t border-line p-3.5">
          <div className="flex items-center gap-3 rounded-[13px] border border-line bg-surface px-3 py-2.5">
            <Initials name={props.user.name} size={36} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold">{props.user.name}</div>
              <div className="truncate text-[11px] text-muted">{props.user.roleLabel}</div>
            </div>
            <form action={signOut}>
              <button className="btn btn-outline btn-icon h-8 w-8 rounded-[10px]" aria-label="Sign out" title="Sign out">
                <LogOut size={15} />
              </button>
            </form>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line px-4 py-3 backdrop-blur-md sm:px-8" style={{ background: "var(--header-bg)" }}>
          <button className="btn btn-outline btn-icon lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu size={18} />
          </button>
          <BrandSwitcher brands={props.brands} currentId={props.currentBrandId} />
          <div className="ml-auto flex items-center gap-2">
            {props.canCreate && (
              <Link href="/posts/new" className="btn btn-primary">
                <Plus size={16} /> <span className="hidden sm:inline">New post</span>
              </Link>
            )}
            <form action={setTheme.bind(null, props.theme === "dark" ? "light" : "dark")}>
              <button className="btn btn-outline btn-icon" aria-label="Toggle dark mode" title="Toggle dark mode">
                {props.theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
              </button>
            </form>
            <Link href="/notifications" className="btn btn-outline btn-icon relative" aria-label={`Notifications${props.unread ? ` (${props.unread} unread)` : ""}`}>
              <Bell size={17} />
              {props.unread > 0 && (
                <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white">
                  {props.unread > 99 ? "99+" : props.unread}
                </span>
              )}
            </Link>
          </div>
        </header>
        <main className="min-w-0 flex-1 px-4 pb-11 pt-6 sm:px-8">{props.children}</main>
      </div>
    </div>
  );
}

function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <Link href={item.href} className="nav-link" data-active={active}>
      <span className="flex w-5 justify-center opacity-85">{item.icon}</span>
      <span className="flex-1">{item.label}</span>
      {item.badge ? <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary">{item.badge}</span> : null}
      {item.tag ? <span className="rounded-md border border-line px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-muted">{item.tag}</span> : null}
    </Link>
  );
}
