/**
 * Where the inline workspace nav replaces the sheet trigger.
 *
 * Five labels fit beside the wordmark from `sm`. A sixth does not, so those
 * navs hold the sheet until `lg`. Measured in Barlow at the real header
 * metrics: six items need 919px of the 976px a 1024px viewport offers, and
 * 827px once `AppNav` tightens its padding and `AppHeader` drops the area
 * badge below `xl` — 149px of slack at the breakpoint itself.
 *
 * Keyed on item count rather than a route href so adding or removing a nav
 * entry cannot silently change the layout of an unrelated workspace.
 */
export const INLINE_NAV_MAX_ITEMS = 5;

export function navIsCompact(nav: { href: string }[]): boolean {
  return nav.length > INLINE_NAV_MAX_ITEMS;
}

/** Tailwind needs literal class names, so both branches are spelled out. */
export function inlineNavClass(nav: { href: string }[]): string {
  return navIsCompact(nav) ? "lg:flex" : "sm:flex";
}

export function navSheetTriggerClass(nav: { href: string }[]): string {
  return navIsCompact(nav) ? "lg:hidden" : "sm:hidden";
}
