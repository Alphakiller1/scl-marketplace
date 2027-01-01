import Link from "next/link";

import { NewPickFab } from "@/components/scl/new-pick-fab";
import { AppNav } from "@/components/app-nav";
import { navIsCompact, navIsCrowded } from "@/lib/app-nav-breakpoint";
import { SclLogo } from "@/components/scl-logo";
import { MobileAppNav } from "@/components/scl/mobile-navigation";
import { ThemeToggle } from "@/components/theme-toggle";
import { SignOutButton } from "@/components/sign-out-button";
import { SCL_BRAND_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

export function AppHeader({
  area,
  nav,
}: {
  area: string;
  nav: { href: string; label: string }[];
}) {
  return (
    <header className="scl-topbar border-border bg-sidebar @container/header sticky top-0 z-40 w-full border-b pt-[env(safe-area-inset-top)]">
      <div
        className={cn(
          "mx-auto flex h-16 items-center justify-between gap-3 px-4 @max-[14rem]/header:gap-0 @max-[14rem]/header:px-1 @min-[40rem]/header:px-6",
          navIsCrowded(nav) ? "max-w-[96rem]" : "max-w-6xl",
        )}
      >
        <div className="flex min-w-0 items-center gap-6">
          <Link
            href="/"
            className="flex min-h-11 min-w-11 items-center gap-2 font-semibold"
          >
            <span className="ring-border-strong flex size-8 shrink-0 items-center justify-center rounded-xl bg-[color:var(--scl-ink-800)] ring-1">
              <SclLogo className="size-5" />
            </span>
            <span className="scl-display max-w-[8.75rem] text-xs leading-tight font-bold tracking-[0.02em] @max-[14rem]/header:hidden @min-[40rem]/header:max-w-none @min-[40rem]/header:text-sm @min-[40rem]/header:whitespace-nowrap">
              {SCL_BRAND_NAME}
            </span>
            {/* Longer navs need this width back until the header is wide. */}
            <span
              className={cn(
                "bg-surface-3 text-muted-foreground hidden shrink-0 rounded-md px-1.5 py-0.5 text-[0.7rem] font-semibold tracking-wide uppercase",
                navIsCrowded(nav)
                  ? "@min-[84rem]/header:inline-flex"
                  : navIsCompact(nav)
                    ? "@min-[78rem]/header:inline-flex"
                    : "@min-[48rem]/header:inline-flex",
              )}
            >
              {area}
            </span>
          </Link>
          <AppNav nav={nav} />
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {area === "Capper" ? <NewPickFab /> : null}
          <ThemeToggle />
          <div className="hidden @min-[40rem]/header:block">
            <SignOutButton />
          </div>
          <MobileAppNav area={area} nav={nav} />
        </div>
      </div>
    </header>
  );
}
