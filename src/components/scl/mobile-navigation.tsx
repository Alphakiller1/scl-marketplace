"use client";

import Link from "next/link";
import {
  ClipboardList,
  FileText,
  LayoutDashboard,
  LogIn,
  Menu,
  Package,
  Plus,
  Trophy,
  UserRound,
  UserRoundPlus,
  Users,
  Zap,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { SclLogo } from "@/components/scl-logo";
import { SignOutButton } from "@/components/sign-out-button";
import { Button } from "@/components/ui/button";
import type { WorkspaceDestination } from "@/lib/auth-routing";
import { navSheetTriggerClass } from "@/lib/app-nav-breakpoint";
import { SCL_BRAND_NAME } from "@/lib/brand";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

type NavItem = {
  href: string;
  label: string;
};

const MARKETING_NAV = [
  { href: "/picks", label: "Picks", icon: Zap },
  { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
  { href: "/discover", label: "Discover", icon: Users },
  { href: "/packages", label: "Packages", icon: Package },
];

const navLinkClass =
  "border-border bg-surface-2/50 hover:bg-surface-2 focus-visible:ring-ring flex min-h-12 items-center gap-3 rounded-xl border px-4 text-base font-semibold outline-none transition-colors focus-visible:ring-2";

export function MobileSiteNav({
  workspace,
}: {
  workspace?: WorkspaceDestination;
}) {
  return (
    <Sheet>
      <SheetTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="size-11 @min-[40rem]/header:hidden"
            aria-label="Open Main menu"
            title="Open Main menu"
          />
        }
      >
        <Menu className="size-5" aria-hidden />
      </SheetTrigger>
      <SheetContent
        side="right"
        className="border-border max-w-sm overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))] [overflow-wrap:anywhere] data-[side=right]:w-[calc(100%-1rem)] max-[300px]:data-[side=right]:w-full [&>button]:top-2 [&>button]:right-2 [&>button]:size-11"
      >
        <SheetHeader className="border-border shrink-0 border-b py-4 pr-14 pl-4">
          <div className="max-[300px]:hidden [@media(max-height:600px)]:hidden">
            <BrandLabel label="Explore SCL" />
          </div>
          <SheetTitle className="text-xl font-bold">Main menu</SheetTitle>
          <SheetDescription className="sr-only">
            Latest picks, rankings, capper records, and marketplace access.
          </SheetDescription>
        </SheetHeader>

        <nav
          className="grid min-w-0 shrink-0 grid-cols-1 gap-2 px-4 max-[300px]:px-2"
          aria-label="Mobile navigation"
        >
          {MARKETING_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <SheetClose
                key={item.href}
                nativeButton={false}
                render={
                  <Link
                    href={item.href}
                    className={cn(
                      navLinkClass,
                      "min-h-13 min-w-0 max-[300px]:px-2",
                    )}
                  />
                }
              >
                <Icon
                  className="size-5 shrink-0 text-[color:var(--scl-blue)]"
                  aria-hidden
                />
                {item.label}
              </SheetClose>
            );
          })}
        </nav>

        <SheetFooter className="border-border shrink-0 border-t">
          {workspace ? (
            <>
              <SheetClose
                nativeButton={false}
                render={
                  <Link
                    href={workspace.href}
                    className="scl-cta-nav scl-public-action flex min-h-12 items-center justify-center gap-2 px-4"
                  />
                }
              >
                <LayoutDashboard className="size-4" aria-hidden />
                {workspace.label}
              </SheetClose>
              <SignOutButton className="border-border min-h-12 w-full justify-center rounded-lg border" />
            </>
          ) : (
            <>
              <SheetClose
                nativeButton={false}
                render={
                  <Link
                    href="/signup"
                    className="scl-cta-brand scl-public-action flex min-h-12 items-center justify-center gap-2 px-4"
                  />
                }
              >
                <UserRoundPlus className="size-4" aria-hidden />
                Join SCL
              </SheetClose>
              <SheetClose
                nativeButton={false}
                render={
                  <Link
                    href="/login"
                    className="border-border hover:bg-surface-2 flex min-h-12 items-center justify-center gap-2 rounded-lg border px-4 font-semibold transition-colors"
                  />
                }
              >
                <LogIn className="size-4" aria-hidden />
                Log in
              </SheetClose>
            </>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export function MobileAppNav({ area, nav }: { area: string; nav: NavItem[] }) {
  return (
    <Sheet>
      <SheetTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className={`size-11 ${navSheetTriggerClass(nav)}`}
            aria-label={`Open ${area} menu`}
            title={`Open ${area} menu`}
          />
        }
      >
        <Menu className="size-5" aria-hidden />
      </SheetTrigger>
      <SheetContent
        side="right"
        className="border-border w-[calc(100%-1rem)] max-w-sm pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <SheetHeader className="border-border border-b px-5 py-5">
          <BrandLabel label={`${area} Workspace`} />
          <SheetTitle className="mt-3 text-xl font-bold">
            Workspace menu
          </SheetTitle>
          <SheetDescription>
            Manage your public record and capper identity.
          </SheetDescription>
        </SheetHeader>

        <nav className="grid gap-2 px-4" aria-label={`${area} Navigation`}>
          {nav.map((item) => {
            const Icon = workspaceIcon(item.href);
            const primary = item.href.includes("/picks/new");
            return (
              <SheetClose
                key={item.href}
                nativeButton={false}
                render={
                  <Link
                    href={item.href}
                    className={
                      primary
                        ? "scl-cta-brand scl-public-action flex min-h-12 items-center justify-center gap-2 px-4"
                        : navLinkClass
                    }
                  />
                }
              >
                <Icon
                  className={
                    primary ? "size-5" : "size-5 text-[color:var(--scl-blue)]"
                  }
                  aria-hidden
                />
                {item.label}
              </SheetClose>
            );
          })}
        </nav>

        <SheetFooter className="border-border border-t">
          <SignOutButton className="min-h-12 w-full justify-center" />
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function workspaceIcon(href: string) {
  if (href.includes("/picks/new")) return Plus;
  if (href.endsWith("/picks")) return ClipboardList;
  if (href.endsWith("/plays")) return ClipboardList;
  if (href.endsWith("/policies")) return FileText;
  if (href.endsWith("/cappers")) return Users;
  if (href.endsWith("/store-setup")) return Package;
  if (href.endsWith("/profile")) return UserRound;
  if (href.endsWith("/recaps")) return FileText;
  return LayoutDashboard;
}

function BrandLabel({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="ring-border-strong flex size-10 items-center justify-center rounded-xl bg-[color:var(--scl-ink-800)] ring-1">
        <SclLogo className="size-6" />
      </span>
      <div>
        <p className="scl-display text-sm font-bold tracking-[0.02em]">
          {SCL_BRAND_NAME}
        </p>
        <p className="text-muted-foreground text-xs">{label}</p>
      </div>
    </div>
  );
}
