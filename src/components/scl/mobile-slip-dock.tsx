"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

/** Never changes, so the store never notifies. Hoisted to keep it referentially stable. */
const subscribeToNothing = () => () => {};

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/**
 * Mobile sticky slip bar — SCL-DESIGN-SPEC STICKY SLIP BAR recipe.
 * Fixed bottom, theme-aware surface with a pink edge and a View slip action.
 *
 * The bar is rendered into `document.body` rather than left where the component
 * sits. `position: fixed` resolves against the nearest ancestor carrying a
 * transform, filter, backdrop-filter, perspective or `contain`, NOT against the
 * viewport — and any one of those anywhere above this component silently turns
 * "pinned to the bottom of the screen" into "pinned to the bottom of that
 * ancestor". On a phone that landed the slip bar in the middle of the board,
 * floating over the prop rows. A portal to the body has no such ancestor, so
 * the bar cannot be captured again by a transform added somewhere up the tree
 * later — which is the part worth having, since the failure is invisible until
 * someone opens the page on a phone.
 *
 * The spacer stays in flow, where the component actually sits, so the last rows
 * of the board still clear the bar.
 *
 * The portal fixes the ancestor case; it does not fix the viewport case.
 * `bottom: 0` means the bottom of the *layout* viewport, and on a phone the
 * visible area (the *visual* viewport) can be smaller than that: pinch-zoom,
 * iOS auto-zooming into any input under 16px, and the on-screen keyboard all
 * leave the bar parked at a bottom the user is no longer looking at — i.e.
 * floating mid-board. `useVisualViewportAnchor` shifts the bar onto the visible
 * bottom edge whenever the two differ, and hides it while the keyboard is up
 * so it does not sit on top of the field being typed into.
 */
function useVisualViewportAnchor(mounted: boolean) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const vv = window.visualViewport;
    const el = ref.current;
    if (!mounted || !vv || !el) return;

    let frame = 0;
    const sync = () => {
      frame = 0;
      const layoutHeight = document.documentElement.clientHeight;
      // Distance from the visible bottom edge down to the layout bottom edge.
      const gap = Math.max(0, layoutHeight - (vv.offsetTop + vv.height));
      // Unzoomed, yet a quarter of the screen gone: that is the keyboard.
      const keyboardOpen = vv.scale < 1.05 && vv.height < layoutHeight * 0.75;
      el.style.transform = gap > 0.5 ? `translate3d(0, ${-gap}px, 0)` : "";
      el.style.visibility = keyboardOpen ? "hidden" : "";
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(sync);
    };

    sync();
    vv.addEventListener("resize", schedule);
    vv.addEventListener("scroll", schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      vv.removeEventListener("resize", schedule);
      vv.removeEventListener("scroll", schedule);
      window.removeEventListener("scroll", schedule);
    };
  }, [mounted]);

  return ref;
}
export function MobileSlipDock({
  title,
  countLabel,
  detail,
  conflict,
  oddsLabel,
  children,
  className,
}: {
  title: string;
  /** e.g. "1 LEG" / "3 LEGS" */
  countLabel: string;
  detail?: ReactNode;
  conflict?: boolean;
  /** Combined or single-leg American odds, or null when not yet combinable. */
  oddsLabel?: string | null;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  // The portal target only exists in the browser, so the bar mounts after
  // hydration. The spacer renders on the server either way, so nothing shifts.
  // `useSyncExternalStore` rather than set-state-in-an-effect: it reports
  // server and client directly, which is what this actually needs, and the
  // effect form is a lint error under react-hooks/set-state-in-effect.
  const mounted = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const anchorRef = useVisualViewportAnchor(mounted);

  // The bar hides for a keyboard. The open sheet must instead stay usable
  // within the visible area, including on browsers that only resize visualViewport.
  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!open || !vv) return;
    function sync() {
      const sheet = sheetRef.current;
      if (!sheet || !vv) return;
      sheet.style.maxHeight = `min(85dvh, ${vv.height}px)`;
      sheet.style.bottom = `${Math.max(0, document.documentElement.clientHeight - vv.height - vv.offsetTop)}px`;
    }
    const frame = requestAnimationFrame(sync);
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
  }, [open]);

  // Large text can wrap the bar. Reserve its actual height at the end of the slate.
  const spacerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = anchorRef.current;
    const spacer = spacerRef.current;
    if (!mounted || !bar || !spacer) return;
    const observer = new ResizeObserver(() => {
      spacer.style.height = `${bar.offsetHeight}px`;
    });
    observer.observe(bar);
    return () => observer.disconnect();
  }, [mounted, anchorRef]);

  const bar = (
    <div
      ref={anchorRef}
      // `lg:hidden` is repeated here because the portal lifts this out of the
      // wrapper below that carries it.
      className="@container/dock fixed inset-x-0 bottom-0 z-40 px-3 lg:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <div className="bg-card text-card-foreground border-t-pink mb-2 flex min-h-16 items-center gap-2 rounded-2xl border border-t-2 px-3 py-2 shadow-[var(--scl-shadow-slip)] @max-[15rem]/dock:mb-1 @max-[15rem]/dock:flex-col @max-[15rem]/dock:items-stretch @max-[15rem]/dock:gap-1 @max-[15rem]/dock:p-1">
        <div className="min-w-0 flex-1" aria-live="polite">
          <div className="flex flex-wrap items-center gap-x-2 font-semibold">
            <span>{countLabel}</span>
            {oddsLabel && <span className="scl-data">{oddsLabel}</span>}
          </div>
          {detail && (
            <div className="text-muted-foreground flex items-center gap-1.5 text-xs">
              {detail}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="scl-cta-brand scl-pick-action min-h-11 max-w-[46%] px-3 @max-[15rem]/dock:max-w-none"
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          {conflict ? "Review conflict" : "View slip"}
        </button>
      </div>
    </div>
  );

  return (
    <div className={cn("lg:hidden", className)}>
      <div
        ref={spacerRef}
        className="h-[calc(80px+env(safe-area-inset-bottom,0px)+0.75rem)]"
        aria-hidden
      />

      {mounted ? createPortal(bar, document.body) : null}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          showCloseButton
          ref={sheetRef}
          className="max-h-[85dvh] gap-0 overflow-hidden rounded-t-2xl p-0 pb-[env(safe-area-inset-bottom,0px)] motion-reduce:transition-none [&>[data-slot=sheet-close]]:top-1.5 [&>[data-slot=sheet-close]]:right-1.5 [&>[data-slot=sheet-close]]:size-11"
        >
          <SheetTitle className="sr-only">{title}</SheetTitle>
          {children}
        </SheetContent>
      </Sheet>
    </div>
  );
}
