/**
 * Where the inline workspace nav replaces the sheet trigger.
 *
 * Breakpoints are rem queries on the header container (`@container/header`),
 * not the viewport, so enlarged browser text falls back to the sheet too.
 *
 * Five labels fit beside the wordmark from 40rem. A sixth does not, so those
 * navs hold the sheet until 62rem. Admin's nine labels need about 1,150px with
 * the wordmark, so a crowded nav waits for 76rem and the header drops its
 * width cap; at 72rem the logo was squashed and the area badge cut to "A".
 * Measured in Barlow at the real header
 * metrics: six items need 919px of the 976px a 1024px viewport offers, and
 * 827px once `AppNav` tightens its padding and `AppHeader` drops the area
 * badge below 78rem — 149px of slack at the breakpoint itself.
 *
 * Keyed on item count rather than a route href so adding or removing a nav
 * entry cannot silently change the layout of an unrelated workspace.
 */
export const INLINE_NAV_MAX_ITEMS = 5;

export function navIsCompact(nav: { href: string }[]): boolean {
  return nav.length > INLINE_NAV_MAX_ITEMS;
}

/** More labels than fit the standard 72rem header beside the wordmark. */
export const COMPACT_NAV_MAX_ITEMS = 7;

export function navIsCrowded(nav: { href: string }[]): boolean {
  return nav.length > COMPACT_NAV_MAX_ITEMS;
}

/** Tailwind needs literal class names, so every branch is spelled out. */
export function inlineNavClass(nav: { href: string }[]): string {
  if (navIsCrowded(nav)) return "@min-[76rem]/header:flex";
  return navIsCompact(nav)
    ? "@min-[62rem]/header:flex"
    : "@min-[40rem]/header:flex";
}

export function navSheetTriggerClass(nav: { href: string }[]): string {
  if (navIsCrowded(nav)) return "@min-[76rem]/header:hidden";
  return navIsCompact(nav)
    ? "@min-[62rem]/header:hidden"
    : "@min-[40rem]/header:hidden";
}
